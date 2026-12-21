import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailRequestSchema,
  verifyEmailSchema,
  type AuthUser,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type VerifyEmailInput,
  type VerifyEmailRequestInput,
} from '@markethub/contracts';
import type { AppConfig } from '@markethub/config';
import { APP_CONFIG } from '../config.module';
import {
  clearCookie,
  parseCookies,
  serializeCookie,
} from '../common/http/cookies';
import {
  ReqMeta,
  type HttpRequestLike,
  type HttpResponseLike,
  type RequestMeta,
} from '../common/http/http';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthService } from './auth.service';
import { CurrentUser, type AuthenticatedUser } from './current-user.decorator';
import { Public } from '../common/http/public.decorator';
import {
  ACCESS_COOKIE,
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_COOKIE,
} from './identity.constants';
import type { IssuedSession } from './session.service';
import { toAuthUser } from './user.presenter';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly auth: AuthService,
  ) {}

  @Public()
  @Post('register')
  async register(
    @Body(new ZodValidationPipe(registerSchema)) input: RegisterInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<{ user: AuthUser }> {
    const user = await this.auth.register(input, meta);
    return { user: toAuthUser(user) };
  }

  @Public()
  @Post('verify-email/request')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestEmailVerification(
    @Body(new ZodValidationPipe(verifyEmailRequestSchema))
    input: VerifyEmailRequestInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<{ accepted: true }> {
    await this.auth.requestEmailVerification(input, meta);
    return { accepted: true };
  }

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(
    @Body(new ZodValidationPipe(verifyEmailSchema)) input: VerifyEmailInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<{ verified: true }> {
    await this.auth.verifyEmail(input.token, meta);
    return { verified: true };
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) input: LoginInput,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: HttpResponseLike,
  ): Promise<{ user: AuthUser }> {
    const session = await this.auth.login(input, meta);
    this.writeSessionCookies(res, session);
    return { user: toAuthUser(session.user) };
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: HttpRequestLike,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: HttpResponseLike,
  ): Promise<{ user: AuthUser }> {
    const raw = parseCookies(req.headers.cookie)[REFRESH_COOKIE];
    if (!raw) {
      throw new UnauthorizedException('Authentication required');
    }
    const session = await this.auth.refresh(raw, meta);
    this.writeSessionCookies(res, session);
    return { user: toAuthUser(session.user) };
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: HttpRequestLike,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: HttpResponseLike,
  ): Promise<void> {
    const raw = parseCookies(req.headers.cookie)[REFRESH_COOKIE];
    try {
      if (raw) {
        await this.auth.logout(raw, meta);
      }
    } finally {
      this.clearSessionCookies(res);
    }
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema))
    input: ForgotPasswordInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<{ accepted: true }> {
    await this.auth.requestPasswordReset(input, meta);
    return { accepted: true };
  }

  @Public()
  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema))
    input: ResetPasswordInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<{ reset: true }> {
    await this.auth.resetPassword(input, meta);
    return { reset: true };
  }

  @Get('me')
  async me(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<{ user: AuthUser }> {
    const user = await this.auth.getMe(current.userId);
    return { user: toAuthUser(user) };
  }

  private writeSessionCookies(
    res: HttpResponseLike,
    session: IssuedSession,
  ): void {
    const secure = this.config.NODE_ENV === 'production';
    res.setHeader('Set-Cookie', [
      serializeCookie(ACCESS_COOKIE, session.accessToken, {
        maxAge: ACCESS_TOKEN_TTL_SECONDS,
        secure,
      }),
      serializeCookie(REFRESH_COOKIE, session.refreshToken, {
        maxAge: session.refreshMaxAgeSeconds,
        secure,
      }),
    ]);
  }

  private clearSessionCookies(res: HttpResponseLike): void {
    const secure = this.config.NODE_ENV === 'production';
    res.setHeader('Set-Cookie', [
      clearCookie(ACCESS_COOKIE, { secure }),
      clearCookie(REFRESH_COOKIE, { secure }),
    ]);
  }
}
