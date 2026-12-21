import { Controller, Get, Header, Res } from '@nestjs/common';

interface ScrapeResponse {
  setHeader: (name: string, value: string) => void;
  end: (body?: string) => void;
}
import { Public } from '../common/http/public.decorator';
import { MetricsService } from './metrics.service';

/**
 * GET /metrics (outside the /api/v1 prefix, like /health). Prometheus is
 * the only intended caller and scrapes it inside the deployment network;
 * Nginx has no location for it, so it is not reachable through the public
 * single origin (ADR-0011). No auth: scrape traffic carries no cookies,
 * and the deployment network is the trust boundary here.
 */
@Public()
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async scrape(@Res() res: ScrapeResponse): Promise<void> {
    res.setHeader('Content-Type', this.metrics.contentType);
    res.end(await this.metrics.render());
  }
}
