import type { RawDb } from './raw-db.js';
import type { DeliveryOutcome, ProviderEvent, WebhookOutcome } from '../application/ports.js';

/** The dedupe key (D5, D42): true when this event id is new. Outcome stays NULL until `setEventOutcome` (same transaction). */
export async function recordEvent(db: RawDb, orderId: string, event: ProviderEvent, now: Date): Promise<boolean> {
  const payload = JSON.stringify(event.payload);
  const inserted = await db.$executeRaw`
    INSERT INTO webhook_events (provider_event_id, order_id, type, first_received_at, payload)
    VALUES (${event.providerEventId}, ${orderId}::uuid, ${event.type}, ${now}::timestamptz, ${payload}::jsonb)
    ON CONFLICT (provider_event_id) DO NOTHING`;
  return inserted === 1;
}

export async function setEventOutcome(db: RawDb, providerEventId: string, outcome: WebhookOutcome): Promise<void> {
  await db.$executeRaw`UPDATE webhook_events SET outcome = ${outcome} WHERE provider_event_id = ${providerEventId}`;
}

/** Append-only: one row per signature-valid delivery. */
export async function recordDelivery(
  db: RawDb, providerEventId: string, orderId: string | null, outcome: DeliveryOutcome, now: Date,
): Promise<void> {
  await db.$executeRaw`
    INSERT INTO webhook_deliveries (provider_event_id, order_id, received_at, outcome)
    VALUES (${providerEventId}, ${orderId}::uuid, ${now}::timestamptz, ${outcome})`;
}
