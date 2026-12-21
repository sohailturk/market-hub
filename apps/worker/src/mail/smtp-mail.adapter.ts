import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { PinoLogger } from 'nestjs-pino';
import type { AppConfig } from '@markethub/config';
import { WORKER_APP_CONFIG } from '../config/worker-config.module';
import type { MailMessage, MailPort } from './mail.port';

/**
 * SMTP implementation of MailPort. Local development targets Mailpit on
 * 1025 (plain SMTP, no auth). Never log the message body or recipient.
 */
@Injectable()
export class SmtpMailAdapter implements MailPort, OnModuleDestroy {
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(
    @Inject(WORKER_APP_CONFIG) config: AppConfig,
    private readonly logger: PinoLogger,
  ) {
    this.from = config.MAIL_FROM;
    this.transporter = createTransport({
      host: config.MAIL_HOST,
      port: config.MAIL_PORT,
      secure: false,
      ignoreTLS: true,
    });
  }

  async send(message: MailMessage): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
    } catch (err) {
      this.logger.error({ err }, 'mail send failed');
      throw err;
    }
  }

  onModuleDestroy(): void {
    this.transporter.close();
  }
}
