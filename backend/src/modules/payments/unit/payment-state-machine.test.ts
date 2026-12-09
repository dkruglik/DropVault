import { describe, expect, it } from 'vitest';
import {
  decideWebhook, ORDER_STATUSES, RESERVATION_STATES, type WebhookDecision, type WebhookEventType,
} from '../domain/payment-state-machine.js';

type Cell = `${(typeof ORDER_STATUSES)[number]}|${WebhookEventType}|${(typeof RESERVATION_STATES)[number]}`;

const IGNORE: WebhookDecision = { kind: 'ignore' };
const LATE: WebhookDecision = { kind: 'late' };

/** The F5 table (§6), one entry per cell: order status x event x reservation state. */
function expected(cell: Cell): WebhookDecision {
  const [status, event, hold] = cell.split('|');
  if (status === 'pending_payment' && event === 'succeeded') return hold === 'active_fresh' ? { kind: 'confirm' } : LATE;
  if (status === 'pending_payment') return { kind: 'fail', release: hold === 'active_fresh' ? 'released' : hold === 'active_expired' ? 'expired' : null };
  if (status === 'failed') return event === 'succeeded' ? LATE : IGNORE;
  return IGNORE;
}

describe('decideWebhook (F5 state machine)', () => {
  const cells = ORDER_STATUSES.flatMap((s) =>
    (['succeeded', 'failed'] as const).flatMap((e) => RESERVATION_STATES.map((h): Cell => `${s}|${e}|${h}`)));

  it('covers 6 statuses x 2 events x 4 reservation states', () => {
    expect(cells).toHaveLength(48);
  });

  it.each(cells)('%s', (cell) => {
    const [status, event, hold] = cell.split('|') as [(typeof ORDER_STATUSES)[number], WebhookEventType, (typeof RESERVATION_STATES)[number]];
    expect(decideWebhook(status, event, hold)).toEqual(expected(cell));
  });
});
