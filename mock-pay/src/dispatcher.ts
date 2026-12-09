import type { WebhookEvent } from './contract.js';
import { signWebhook } from './signature.js';
import type { SessionRecord } from './store.js';

export interface Deps {
  /** Epoch milliseconds. */
  readonly now: () => number;
  readonly fetchFn: typeof fetch;
  /** Used for slow payments, dev `delayMs` and delivery backoff; tests inject an instant one. */
  readonly delay: (ms: number) => Promise<void>;
}

export const DELIVERY_BACKOFF_MS = [1000, 2000, 4000, 8000, 16000] as const;
const DELIVERY_TIMEOUT_MS = 5000;

export type Logger = { warn: (obj: object, msg: string) => void; error: (obj: object, msg: string) => void };

/** Signs and POSTs events; every attempt is signed anew so a retry is never stale (D30). */
export class WebhookDispatcher {
  private readonly pending = new Set<Promise<void>>();

  constructor(
    private readonly url: string,
    private readonly secret: string,
    private readonly deps: Deps,
    private readonly log: Logger,
  ) {}

  /** The stable event for a session and type; created on first use. */
  eventFor(session: SessionRecord, type: WebhookEvent['type']): WebhookEvent {
    const known = session.events.get(type);
    if (known !== undefined) return known;
    const event: WebhookEvent = {
      id: `evt_${session.id}_${type.split('.')[1] ?? type}`,
      type,
      created: Math.floor(this.deps.now() / 1000),
      data: {
        sessionId: session.id,
        amount: session.amount,
        currency: session.currency,
        metadata: { order_id: session.orderId },
      },
    };
    session.events.set(type, event);
    return event;
  }

  /** Runs `job` in the background; `idle()` waits for it (tests, shutdown). */
  track(job: () => Promise<void>): void {
    const p = job().catch(() => this.log.error({}, 'background job failed')).finally(() => this.pending.delete(p));
    this.pending.add(p);
  }

  async idle(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }

  /** One delivery with retries and backoff on any non-2xx (a 404 included) or network error. */
  async deliver(event: WebhookEvent): Promise<boolean> {
    const body = JSON.stringify(event);
    let last = 'network';
    for (let attempt = 0; attempt <= DELIVERY_BACKOFF_MS.length; attempt += 1) {
      last = await this.attemptOnce(body);
      if (last === 'ok') return true;
      const wait = DELIVERY_BACKOFF_MS[attempt];
      if (wait !== undefined) await this.deps.delay(wait);
    }
    this.log.warn({ eventId: event.id, lastStatus: last }, 'webhook delivery gave up');
    return false;
  }

  /** 'ok', the HTTP status as text, or 'network'. */
  private async attemptOnce(body: string): Promise<string> {
    const t = Math.floor(this.deps.now() / 1000);
    try {
      const res = await this.deps.fetchFn(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-mockpay-signature': signWebhook(this.secret, body, t) },
        body,
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      });
      return res.ok ? 'ok' : String(res.status);
    } catch {
      return 'network';
    }
  }
}
