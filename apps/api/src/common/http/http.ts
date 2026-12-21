import {
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  CanActivate,
  Injectable,
  Inject,
} from '@nestjs/common';
import type { AppConfig } from '@markethub/config';
import { APP_CONFIG } from '../../config.module';

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
}

export { RequestLike };

function firstHeader(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export function extractClientMeta(req: RequestLike): RequestMeta {
  const forwarded = firstHeader(req.headers['x-forwarded-for']);
  const forwardedIp = forwarded?.split(',')[0]?.trim();
  const ip = forwardedIp || req.ip || req.socket?.remoteAddress;
  const userAgent = firstHeader(req.headers['user-agent']);
  return {
    ip: ip ? ip.slice(0, 100) : undefined,
    userAgent: userAgent ? userAgent.slice(0, 512) : undefined,
  };
}

export const ReqMeta = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestMeta => {
    const req = ctx.switchToHttp().getRequest<RequestLike>();
    return extractClientMeta(req);
  },
);

/**
 * CSRF boundary approved in ADR-0004 Decision 7: every state-changing
 * request (POST/PUT/PATCH/DELETE) must carry the exact approved Origin.
 * Applies to authenticated and unauthenticated requests alike.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      method: string;
      url?: string;
      headers: Record<string, string | string[] | undefined>;
    }>();
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      return true;
    }
    // Provider webhooks are authenticated by HMAC signature instead of a
    // browser Origin (ADR-0008): non-browser callers cannot send Origin.
    const url = req.url ?? '';
    if (method === 'POST' && url.startsWith('/api/v1/payments/webhook')) {
      return true;
    }
    const origin = firstHeader(req.headers.origin);
    if (origin !== this.config.APP_ORIGIN) {
      throw new ForbiddenException('Origin check failed');
    }
    return true;
  }
}

export interface HttpResponseLike {
  setHeader(name: string, value: string | string[]): unknown;
}

export interface HttpRequestLike {
  headers: Record<string, string | string[] | undefined>;
}
