import { z } from 'zod';
import { PROVIDER_TIMEOUT_MS } from '../../config/parts.js';
import { EmailSendError, type EmailMessage, type EmailProvider } from './email-provider.js';

export interface MailpitOptions {
  /** `MAILPIT_API_URL`, for example `http://mailpit:8025`. */
  readonly apiUrl: string;
  /** `EMAIL_FROM`. */
  readonly from: string;
  readonly fetchFn?: typeof fetch;
  readonly timeoutMs?: number;
}

const SendReply = z.object({ ID: z.string().min(1) });

/** Mailpit's HTTP send API (`POST /api/v1/send`) over plain `fetch`: no SMTP library (D20). */
export class MailpitEmailProvider implements EmailProvider {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly url: string;

  constructor(private readonly options: MailpitOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? PROVIDER_TIMEOUT_MS;
    this.url = new URL('/api/v1/send', options.apiUrl).toString();
  }

  async send(message: EmailMessage): Promise<void> {
    let response: Response;
    try {
      response = await this.fetchFn(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          From: { Email: this.options.from },
          To: [{ Email: message.to }],
          Subject: message.subject,
          Text: message.text,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new EmailSendError(timedOut ? 'TIMEOUT' : 'NETWORK');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new EmailSendError(`HTTP_${response.status}`);
    }
    const reply = SendReply.safeParse(await response.json().catch(() => null));
    if (!reply.success) throw new EmailSendError('INVALID_REPLY');
  }
}
