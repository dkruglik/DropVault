import { ORDER_STATUSES, type OrderStatus } from '@dropvault/shared';
import { ORDER_STATUS_LABELS } from '../labels';
import classes from './backoffice.module.css';

export interface OrdersFiltersProps {
  status: OrderStatus | undefined;
  offerId: string | undefined;
  onChange: (changes: Record<string, string | null>) => void;
}

export function OrdersFilters({ status, offerId, onChange }: OrdersFiltersProps) {
  return (
    <div role="search" aria-label="Filter orders" className={classes.filters}>
      <div className={classes.field}>
        <label htmlFor="orders-status">Status</label>
        <select id="orders-status" className={classes.control} value={status ?? ''} onChange={(e) => onChange({ status: e.target.value, page: null })}>
          <option value="">All statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
      {offerId === undefined ? null : (
        <p>
          One drop only.{' '}
          <button type="button" className={classes.linkButton} onClick={() => onChange({ offerId: null, page: null })}>
            Show all drops
          </button>
        </p>
      )}
    </div>
  );
}
