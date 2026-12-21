import { Controller, Get, NotFoundException } from '@nestjs/common';
import { Public } from '../common/http/public.decorator';

@Public()
@Controller('__diag')
export class DiagnosticsController {
  @Get('not-found')
  notFound(): never {
    throw new NotFoundException('diagnostic not found');
  }

  @Get('boom')
  boom(): never {
    throw new Error('boom — must not leak');
  }

  /** Sleeps 3s so shutdown tests have a request in flight while draining. */
  @Get('slow')
  async slow(): Promise<{ ok: true }> {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    return { ok: true };
  }
}
