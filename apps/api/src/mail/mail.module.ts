import { Module } from '@nestjs/common';
import { MAIL_PORT } from './mail.port';
import { SmtpMailAdapter } from './smtp-mail.adapter';

@Module({
  providers: [
    SmtpMailAdapter,
    { provide: MAIL_PORT, useExisting: SmtpMailAdapter },
  ],
  exports: [MAIL_PORT],
})
export class MailModule {}
