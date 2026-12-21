export const MAIL_PORT = Symbol('MAIL_PORT');

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * Provider-neutral mail boundary. The SMTP/Mailpit adapter is one
 * implementation; tests and later providers swap behind this port.
 */
export interface MailPort {
  send(message: MailMessage): Promise<void>;
}
