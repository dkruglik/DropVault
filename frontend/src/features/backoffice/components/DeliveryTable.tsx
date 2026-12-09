import type { WebhookDeliveryDto } from '@dropvault/shared';
import { formatInstant } from '../labels';
import classes from './backoffice.module.css';

/** D42: one row per signature-valid delivery, so three duplicate deliveries show as three rows. */
export function DeliveryTable({ deliveries }: { deliveries: readonly WebhookDeliveryDto[] }) {
  if (deliveries.length === 0) return <p>No webhook deliveries yet.</p>;
  return (
    <div role="region" aria-label="Webhook deliveries" tabIndex={0} className={classes.tableWrap}>
      <table className={classes.table}>
        <caption>Webhook deliveries</caption>
        <thead>
          <tr>
            <th scope="col">Received</th>
            <th scope="col">Event</th>
            <th scope="col">Outcome</th>
          </tr>
        </thead>
        <tbody>
          {deliveries.map((d, i) => (
            <tr key={`${d.providerEventId}-${d.receivedAt}-${i}`}>
              <td data-label="Received">{formatInstant(d.receivedAt)}</td>
              <td data-label="Event">{d.providerEventId}</td>
              <td data-label="Outcome">{d.outcome}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
