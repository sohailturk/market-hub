import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createServer, type Server } from 'node:http';
import { PinoLogger } from 'nestjs-pino';
import type { AppConfig } from '@markethub/config';
import { WORKER_APP_CONFIG } from '../config/worker-config.module';
import { WorkerMetricsService } from './metrics.service';

/**
 * M13: the worker has no HTTP API, so Prometheus gets a tiny scrape-only
 * server on METRICS_PORT serving GET /metrics and GET /health. It binds
 * inside the deployment network only and is never routed through Nginx.
 */
@Injectable()
export class MetricsServerService implements OnModuleInit, OnModuleDestroy {
  private server: Server | null = null;

  constructor(
    private readonly metrics: WorkerMetricsService,
    private readonly logger: PinoLogger,
    @Inject(WORKER_APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    this.server = createServer((req, res) => {
      void this.handle(req.url ?? '/', res);
    });
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(this.config.METRICS_PORT, () => resolve());
    });
    this.logger.info({ port: this.config.METRICS_PORT }, 'Worker metrics server listening');
  }

  private async handle(url: string, res: { writeHead: (s: number, h?: Record<string, string>) => void; end: (b?: string) => void }): Promise<void> {
    const path = url.split('?')[0];
    if (path === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"status":"ok"}');
      return;
    }
    if (path === '/metrics') {
      res.writeHead(200, { 'Content-Type': this.metrics.contentType });
      res.end(await this.metrics.render());
      return;
    }
    res.writeHead(404);
    res.end('not found');
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    this.server = null;
  }
}
