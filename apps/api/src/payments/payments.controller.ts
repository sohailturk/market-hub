import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { Public } from '../common/http/public.decorator';
import {
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
} from './fake-payment.adapter';
import { PaymentsService } from './payments.service';
import { RateLimitService } from '../identity/rate-limit.service';
import { extractClientMeta } from '../common/http/http';

interface WebhookRequestLike {
  headers: Record<string, string | string[] | undefined>;
  rawBody?: Buffer;
  ip?: string;
  socket?: { remoteAddress?: string };
}

/**
 * Fake-provider webhook receiver. Public in the auth sense (providers hold
 * no session), authenticated instead by HMAC signature + timestamp checked
 * before any state change (ADR-0008). The Origin guard exempts this route
 * because non-browser callers cannot send a browser Origin.
 */
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly rateLimit: RateLimitService,
  ) {}

  @Public()
  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  async webhook(
    @Req() req: WebhookRequestLike,
    @Headers(WEBHOOK_SIGNATURE_HEADER) signature: string | undefined,
    @Headers(WEBHOOK_TIMESTAMP_HEADER) timestamp: string | undefined,
  ) {
    const rawBuffer = req.rawBody ?? Buffer.alloc(0);
    const rawBody = rawBuffer.toString('utf8');
    // Bound work before HMAC verification: oversized/flooding callers are
    // rejected cheaply (issue #46). Signature is still verified before parse.
    const ip = extractClientMeta(req).ip ?? 'unknown';
    await this.rateLimit.assertWebhookAllowed(ip, rawBuffer.length);
    const result = await this.payments.handleWebhook(
      rawBody,
      signature,
      timestamp,
    );
    return { received: true, duplicate: result.duplicate };
  }
}
