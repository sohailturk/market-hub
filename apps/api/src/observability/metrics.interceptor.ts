import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { MetricsService } from './metrics.service';

interface HttpRequestLike {
  method?: string;
  url?: string;
  route?: { path?: string };
  res?: { statusCode?: number };
}

/** Route template when Nest has matched one; otherwise a bounded fallback. */
function routeLabel(req: HttpRequestLike): string {
  if (req.route?.path) return req.route.path;
  const path = (req.url ?? '').split('?')[0] ?? '';
  // Never label with raw ids (unbounded cardinality): collapse after /api/v1/<resource>.
  const parts = path.split('/').filter(Boolean);
  return parts.length > 0 ? `/${parts.slice(0, 2).join('/')}` : '/';
}

/** Records every HTTP request into the Prometheus registry (ADR-0011). */
@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<HttpRequestLike>();
    const res = context.switchToHttp().getResponse<{ statusCode?: number }>();
    const start = process.hrtime.bigint();
    const record = (statusCode: number): void => {
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      this.metrics.recordHttp(req.method ?? 'UNKNOWN', routeLabel(req), statusCode, seconds);
    };
    return next.handle().pipe(
      tap({
        next: () => record(res.statusCode ?? 200),
        error: () => record(500),
      }),
    );
  }
}
