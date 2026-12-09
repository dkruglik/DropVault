import { randomUUID } from 'node:crypto';
import type { WebhookEvent } from './contract.js';

export type SessionStatus = 'open' | 'processing' | 'succeeded' | 'failed';

export interface SessionRecord {
  readonly id: string;
  status: SessionStatus;
  readonly amount: number;
  readonly currency: string;
  readonly orderId: string;
  /** One event per type, so every delivery of a type carries the same stable event id. */
  readonly events: Map<WebhookEvent['type'], WebhookEvent>;
}

export interface RefundRecord {
  readonly id: string;
  readonly sessionId: string;
  readonly amount: number;
}

/** In-memory state; mock-pay is a stand-in and loses it on restart. */
export class MockPayStore {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly sessionKeys = new Map<string, { id: string; fingerprint: string }>();
  private readonly refundKeys = new Map<string, RefundRecord>();
  private readonly refundsBySession = new Map<string, RefundRecord>();
  private failNextRefunds = 0;

  session(id: string): SessionRecord | undefined {
    return this.sessions.get(id);
  }

  /** The session first created under this key, with the fingerprint of its request. */
  sessionForKey(key: string): { session: SessionRecord; fingerprint: string } | undefined {
    const known = this.sessionKeys.get(key);
    const session = known === undefined ? undefined : this.sessions.get(known.id);
    return known === undefined || session === undefined ? undefined : { session, fingerprint: known.fingerprint };
  }

  saveSession(key: string, session: SessionRecord, fingerprint: string): void {
    this.sessions.set(session.id, session);
    this.sessionKeys.set(key, { id: session.id, fingerprint });
  }

  refundForKey(key: string): RefundRecord | undefined {
    return this.refundKeys.get(key);
  }

  refundForSession(sessionId: string): RefundRecord | undefined {
    return this.refundsBySession.get(sessionId);
  }

  /** Called only for a successful refund (D43). */
  saveRefund(key: string, refund: RefundRecord): void {
    this.refundsBySession.set(refund.sessionId, refund);
    this.refundKeys.set(key, refund);
  }

  setFailNext(count: number): void {
    this.failNextRefunds = count;
  }

  /** True (and counts one down) while a forced refund failure is pending. */
  takeFailNext(): boolean {
    if (this.failNextRefunds <= 0) return false;
    this.failNextRefunds -= 1;
    return true;
  }

  newId(prefix: string): string {
    return `${prefix}_${randomUUID().replaceAll('-', '')}`;
  }
}
