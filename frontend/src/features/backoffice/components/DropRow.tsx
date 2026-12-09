import type { AdminDrop } from '@dropvault/shared';
import { Link } from 'react-router';
import { DvBadge, DvButton, StockMeter } from '../../../shared/ds';
import { formatPrice } from '../../../shared/lib/format';
import { formatInstant } from '../labels';
import classes from './backoffice.module.css';

const STATE_LABELS: Record<AdminDrop['state'], string> = { upcoming: 'Upcoming', live: 'Live', sold_out: 'Sold out', ended: 'Ended' };

export function DropRow({ drop, onToggle }: { drop: AdminDrop; onToggle: (drop: AdminDrop) => void }) {
  const verb = drop.paused ? 'Resume' : 'Pause';
  return (
    <tr>
      <th scope="row">
        <Link to={`/admin/orders?offerId=${drop.id}`}>{drop.title}</Link>
        <span className={classes.sub}>
          {drop.gameName} · {drop.stockType}
        </span>
      </th>
      <td data-label="State">
        <DvBadge variant="light">{STATE_LABELS[drop.state]}</DvBadge>{' '}
        {drop.paused ? (
          <DvBadge color="yellow" variant="filled">
            Paused
          </DvBadge>
        ) : null}
      </td>
      <td data-label="Stock" className={classes.stock}>
        <StockMeter available={drop.available} reserved={drop.reserved} sold={drop.sold} />
      </td>
      <td data-label="Price">{formatPrice(drop.priceMinor, drop.currency)}</td>
      <td data-label="Window">
        {formatInstant(drop.opensAt)} to {formatInstant(drop.endsAt)}
      </td>
      <td data-label="Actions">
        <DvButton type="button" size="xs" variant="default" aria-label={`${verb} ${drop.title}`} onClick={() => onToggle(drop)}>
          {verb}
        </DvButton>
      </td>
    </tr>
  );
}
