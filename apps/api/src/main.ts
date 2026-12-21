import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger, LoggerErrorInterceptor, PinoLogger } from 'nestjs-pino';
import { loadConfig, loadEnvFile } from '@markethub/config';
import { AppModule } from './app.module';
import { APP_CONFIG } from './config.module';
import { ShutdownService } from './health/shutdown.service';
import { initTracing, shutdownTracing } from './observability/tracing';
import type { AppConfig } from '@markethub/config';
import type { IncomingMessage, ServerResponse } from 'node:http';

// Tunables — move to config if they need to vary per environment.
const MAX_BODY_BYTES = 1_000_000; // 1 MB
const SHUTDOWN_GRACE_MS = 25_000;

// Load repo-root .env for local dev; real environment variables still win.
loadEnvFile();

async function bootstrap(): Promise<void> {
  // --- 1. Config (single source of truth) -------------------------------
  let validatedConfig: AppConfig;
  try {
    validatedConfig = loadConfig();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`config: ${message}\n`);
    process.exit(1);
  }

  // --- 2. Tracing before Nest (ADR-0011) --------------------------------
  // Must run before NestFactory so auto-instrumentation patches
  // http/pg/redis before modules load them.
  initTracing(validatedConfig, 'markethub-api');

  // --- 3. Nest app ------------------------------------------------------
  // rawBody retained for webhook HMAC verification over the exact bytes.
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });
  app.useLogger(app.get(Logger));
  app.useGlobalInterceptors(new LoggerErrorInterceptor());

  // REST API under /api/v1 (AGENTS.md §12). Health and non-production
  // diagnostics keep their M1 paths because Nginx rewrites them explicitly.
  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
      { path: 'metrics', method: RequestMethod.GET },
      { path: '__diag/not-found', method: RequestMethod.GET },
      { path: '__diag/boom', method: RequestMethod.GET },
      { path: '__diag/slow', method: RequestMethod.GET },
    ],
  });

  const shutdown = app.get(ShutdownService);

  // --- 4. HTTP middleware (registered before listen so it runs first) ---
  // NOTE: This middleware is intentionally registered here (not in a
  // module) so it runs ahead of the router and can reject oversized
  // bodies cheaply. Keep the ordering.
  app.use(
    (
      req: IncomingMessage,
      res: ServerResponse,
      next: () => void,
    ): void => {
      // Global request-size cap (issue #46): reject honest oversized
      // bodies cheaply. NOTE: chunked transfer encoding has no
      // content-length; the body-parser limit is the real defense. This
      // is a fast-path only.
      const cl = req.headers['content-length'];
      const values = Array.isArray(cl) ? cl : cl ? [cl] : [];
      // Reject duplicate/conflicting Content-Length headers outright.
      if (values.length > 1) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Bad Request');
        return;
      }
      const len = values.length === 1 ? Number(values[0]) : NaN;
      if (Number.isFinite(len) && len > MAX_BODY_BYTES) {
        res.statusCode = 413;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Connection', 'close');
        res.end('Payload Too Large');
        return;
      }

      // Count in-flight requests so beforeApplicationShutdown can wait
      // for them to finish before Nest closes the HTTP server.
      shutdown.beginRequest();
      res.once('close', () => shutdown.endRequest());
      next();
    },
  );

  // --- 5. Shutdown (owned exclusively by this handler) ------------------
  // We do NOT call enableShutdownHooks(..., { useProcessExit: true })
  // because that would race with this handler and could skip
  // shutdownTracing(). This handler is the single owner of shutdown:
  //   1. mark shutting down (readiness flips, new requests rejected)
  //   2. app.close() -> beforeApplicationShutdown waits for in-flight
  //   3. shutdownTracing() flushes span exporters
  //   4. process.exit(0)
  // A force-exit timer guarantees the process dies if any step hangs.
  let shuttingDown = false;
  const onSignal = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;

    const log = app.get(PinoLogger);
    shutdown.markShuttingDown(signal);
    log.info({ signal }, 'shutdown: signal received');

    const forceExit = setTimeout(() => {
      process.stderr.write(
        `shutdown: force-exit after ${SHUTDOWN_GRACE_MS}ms\n`,
      );
      process.exit(1);
    }, SHUTDOWN_GRACE_MS);
    forceExit.unref();

    void (async () => {
      try {
        await app.close();
        await shutdownTracing();
        clearTimeout(forceExit);
        // The 'exit' event lets pino's transport flushSync buffered
        // lines (e.g. "shutdown: resources closed"). A signal kill
        // dropped the last line in testing, so we exit explicitly.
        process.exit(0);
      } catch (err) {
        const msg = err instanceof Error ? err.stack ?? err.message : String(err);
        process.stderr.write(`shutdown: failed: ${msg}\n`);
        clearTimeout(forceExit);
        process.exit(1);
      }
    })();
  };
  process.once('SIGTERM', () => onSignal('SIGTERM'));
  process.once('SIGINT', () => onSignal('SIGINT'));

  // --- 6. Listen --------------------------------------------------------
  await app.listen(validatedConfig.PORT);

  // Use the already-registered nestjs-pino Logger (avoid resolve() after
  // listen, which creates a new context and can fail with no error logged).
  const log = app.get(Logger);
  log.log(
    {
      NODE_ENV: validatedConfig.NODE_ENV,
      PORT: validatedConfig.PORT,
      LOG_LEVEL: validatedConfig.LOG_LEVEL,
    },
    'API listening',
  );
}

bootstrap().catch((err) => {
  const message = err instanceof Error ? err.stack ?? err.message : String(err);
  process.stderr.write(`bootstrap failed: ${message}\n`);
  process.exit(1);
});