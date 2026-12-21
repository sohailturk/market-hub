import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { IS_PUBLIC_KEY } from '../common/http/public.decorator';
import { AuthenticatedUser } from './current-user.decorator';
import { ACCESS_COOKIE } from './identity.constants';
import { PrismaService } from '../platform/prisma.service';

export const IS_ADMIN_KEY = 'is_admin';
export const IS_MERCHANT_OWNER_KEY = 'merchant_owner';
export const IS_MERCHANT_MEMBER_KEY = 'merchant_member';

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = req.user;
    if (!user || user.platformRole !== 'ADMIN') {
      throw new ForbiddenException('Admin access required');
    }
    return true;
  }
}

/** Verifies the short-lived access JWT from the httpOnly cookie. */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const req = context.switchToHttp().getRequest<RequestWithAuth>();
    const cookie = req.headers.cookie as string | undefined;
const token = cookie ? parseCookieHeader(cookie)[ACCESS_COOKIE] : undefined;

    if (isPublic) {
      if (token) {
        const user = await this.tryVerify(token);
        if (user) {
          req.user = user;
        }
      }
      return true;
    }

    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    const user = await this.tryVerify(token);
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }
    req.user = user;
    return true;
  }

  private async tryVerify(token: string): Promise<AuthenticatedUser | null> {
    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        algorithms: ['HS256'],
      });
    } catch {
      return null;
    }

    if (
      typeof payload.sub !== 'string' ||
      (payload.platform_role !== 'CUSTOMER' &&
        payload.platform_role !== 'ADMIN')
    ) {
      return null;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, status: true, platformRole: true },
    });
    if (!user || user.status !== 'ACTIVE') {
      return null;
    }
    if (user.platformRole !== 'CUSTOMER' && user.platformRole !== 'ADMIN') {
      return null;
    }

    return {
      userId: user.id,
      platformRole: user.platformRole,
    };
  }
}

interface AccessTokenPayload {
  sub?: unknown;
  platform_role?: unknown;
}

interface RequestWithAuth {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthenticatedUser;
}

function parseCookieHeader(cookieHeader: string | undefined): { [key: string]: string } {
  if (!cookieHeader) return {};
  return cookieHeader
    .split(';')
    .map((c) => c.trim())
    .reduce((acc, cookie) => {
      const [key, ...value] = cookie.split('=');
      if (key && value.length > 0) {
        acc[key] = value.join('=');
      }
      return acc;
    }, {} as { [key: string]: string });
}