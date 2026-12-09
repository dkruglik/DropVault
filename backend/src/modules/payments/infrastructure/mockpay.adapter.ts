import { z } from 'zod';
import { PROVIDER_TIMEOUT_MS } from '../../../config/parts.js';
import { ProviderUnavailableError } from '../../../shared/errors/index.js';
import type {
  CreateSessionInput, PaymentProviderPort, ProviderSession, RefundResult,
} from '../application/ports.js';

export interface MockPayOptions {
  /** `MOCKPAY_INTERNAL_URL`. */
  readonly baseUrl: string;
  /** The `payments:write` key; sent only as a Bearer header, never logged. */
  readonly apiKey: string;
  readonly fetchFn?: typeof fetch;
  readonly timeoutMs?: number;
}

const SessionReply = z.object({ id: z.string().min(1), redirectUrl: z.string().min(1) });
const RefundReply = z.object({ id: z.string().min(1), status: z.literal('refunded') });
const ErrorReply = z.object({ error: z.object({ code: z.string() }) });

/** A provider call that did not end in a usable 2xx reply; only the status and code are kept, never the body. */
class ProviderCallError extends Error {
  constructor(readonly status: string, readonly code: string) {
    super(`provider call failed: ${status} ${code}`);
    this.name = 'ProviderCallError';
  }
}

/** The mock-pay HTTP adapter (plain `fetch`, 5 s timeout, zod-validated replies). */
export class MockPayAdapter implements PaymentProviderPort {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: MockPayOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? PROVIDER_TIMEOUT_MS;
  }

  async createSession(input: CreateSessionInput): Promise<ProviderSession> {
    try {
      const reply = await this.post('/v1/sessions', `checkout:${input.orderId}`, {
        amount: input.amountMinor, currency: input.currency, metadata: { order_id: input.orderId },
      });
      const session = SessionReply.parse(reply);
      return { sessionId: session.id, redirectUrl: session.redirectUrl };
    } catch (err) {
      throw new ProviderUnavailableError({ cause: asCallError(err) });
    }
  }

  async refund(input: { orderId: string; sessionId: string }): Promise<RefundResult> {
    try {
      RefundReply.parse(await this.post('/v1/refunds', `refund:${input.orderId}`, { sessionId: input.sessionId }));
      return { ok: true };
    } catch (err) {
      const failure = asCallError(err);
      return { ok: false, status: failure.status, code: failure.code };
    }
  }

  private async post(path: string, idempotencyKey: string, body: unknown): Promise<unknown> {
    const response = await this.fetchFn(new URL(path, this.options.baseUrl), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.options.apiKey}`,
        'idempotency-key': idempotencyKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await response.text();
    if (!response.ok) throw new ProviderCallError(String(response.status), errorCodeOf(text));
    return JSON.parse(text);
  }
}

function errorCodeOf(text: string): string {
  try {
    return ErrorReply.parse(JSON.parse(text)).error.code;
  } catch {
    return 'UNKNOWN';
  }
}

function asCallError(err: unknown): ProviderCallError {
  if (err instanceof ProviderCallError) return err;
  if (err instanceof z.ZodError || err instanceof SyntaxError) return new ProviderCallError('200', 'INVALID_RESPONSE');
  const name = err instanceof Error ? err.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return new ProviderCallError('none', 'TIMEOUT');
  return new ProviderCallError('none', 'NETWORK');
}
