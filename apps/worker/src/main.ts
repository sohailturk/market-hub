import { loadConfig, loadEnvFile } from '@markethub/config';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';
import { WORKER_APP_CONFIG } from './config/worker-config.module';
import type { AppConfig } from '@markethub/config';
import { initTracing, shutdownTracing } from './observability/tracing';

loadEnvFile();

async function bootstrap(): Promise<void> {
  // M13: tracing before NestFactory so auto-instrumentation patches early.
  try {
    initTracing(loadConfig(process.env), 'markethub-worker');
  } catch {
    // WorkerConfigModule surfaces the real config error during bootstrap.
  }
  const app = await NestFactory.createApplicationContext(WorkerModule);

  const config = app.get<AppConfig>(WORKER_APP_CONFIG);
  console.log(`Worker starting in ${config.NODE_ENV} mode...`);
  console.log('Worker is ready and processing jobs');

  // Graceful shutdown (Issue 30): on SIGTERM/SIGINT, close the Nest context
  // so BullMQ workers, the outbox relay, and Prisma/Redis connections shut
  // down cleanly via their OnModuleDestroy hooks. A bounded timeout forces
  // exit if close() hangs, so a stopped worker never blocks deployment.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);

  let shuttingDown = false;
  const onSignal = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceExit = setTimeout(() => process.exit(1), 25_000);
    forceExit.unref();
    try {
      await app.close();
      await shutdownTracing();
    } catch {
      // fall through to force exit
    }
    clearTimeout(forceExit);
    process.exit(0);
  };
  process.once('SIGTERM', () => void onSignal());
  process.once('SIGINT', () => void onSignal());
}

bootstrap().catch((err) => {
  console.error('Worker failed to start:', err);
  process.exit(1);
});