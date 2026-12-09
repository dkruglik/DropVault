import { EmailSendError, type EmailMessage, type EmailProvider } from './email-provider.js';

/** Tests: keeps every attempted message in memory; nothing leaves the process. */
export class MemoryEmailProvider implements EmailProvider {
  /** Messages the provider accepted. */
  readonly sent: EmailMessage[] = [];
  /** Every call, accepted or not, in order. */
  readonly attempts: EmailMessage[] = [];
  /** The next `send` calls fail this many times. */
  failNext = 0;

  send(message: EmailMessage): Promise<void> {
    this.attempts.push(message);
    if (this.failNext > 0) {
      this.failNext -= 1;
      return Promise.reject(new EmailSendError('MEMORY_FAILURE'));
    }
    this.sent.push(message);
    return Promise.resolve();
  }
}
