import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger, LoggerErrorInterceptor, PinoLogger } from 'nestjs-pino';
import { loadConfig } from '@markethub/config';
import { AppModule } from './app.module';
import { APP_CONFIG } from './config.module';
import { ShutdownService } from './health/shutdown.service';
import type { AppConfig } from '@markethub/config';

async function bootstrap(): Promise<void> {
  try {
    loadConfig();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }

  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.useGlobalInterceptors(new LoggerErrorInterceptor());
  // useProcessExit: after hooks, Nest exits via process.exit(0) instead of
  // re-sending the signal to itself. The 'exit' event is what lets pino's
  // transport flushSync buffered lines (e.g. "shutdown: resources closed");
  // a signal kill dropped the last line in testing.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT'], { useProcessExit: true });

  const shutdown = app.get(ShutdownService);
  // Count in-flight requests so beforeApplicationShutdown can wait for them
  // to finish before Nest closes the HTTP server. Registered before listen()
  // so it runs ahead of the router.
  app.use(
    (
      _req: unknown,
      res: { once: (event: string, listener: () => void) => void },
      next: () => void,
    ) => {
      shutdown.beginRequest();
      res.once('close', () => shutdown.endRequest());
      next();
    },
  );

  const onSignal = (signal: string): void => {
    shutdown.markShuttingDown(signal);
    const forceExit = setTimeout(() => process.exit(1), 25_000);
    forceExit.unref();
    void (async () => {
      try {
        await app.close();
      } catch {
        process.exit(1);
      }
      clearTimeout(forceExit);
    })();
  };
  process.once('SIGTERM', () => onSignal('SIGTERM'));
  process.once('SIGINT', () => onSignal('SIGINT'));

  const config = app.get<AppConfig>(APP_CONFIG);
  await app.listen(config.PORT);

  const log = await app.resolve(PinoLogger);
  log.info(
    {
      NODE_ENV: config.NODE_ENV,
      PORT: config.PORT,
      LOG_LEVEL: config.LOG_LEVEL,
    },
    'API listening',
  );
}

bootstrap();
