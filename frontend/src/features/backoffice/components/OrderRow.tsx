import type { AdminOrder } from '@dropvault/shared';
import { Link } from 'react-router';
import { formatPrice } from '../../../shared/lib/format';
import { formatInstant, formatSerials } from '../labels';
import { OrderStatusBadge } from './OrderStatusBadge';
import classes from './backoffice.module.css';

export function OrderRow({ order }: { order: AdminOrder }) {
  const gift = order.beneficiaryHandle !== order.buyerHandle;
  return (
    <tr>
      <th scope="row">
        <Link to={`/admin/orders/${order.id}`}>{order.offerTitle}</Link>
      </th>
      <td data-label="Player">
        {order.buyerHandle}
        {gift ? <span className={classes.sub}>Gift to {order.beneficiaryHandle}</span> : null}
      </td>
      <td data-label="Units">{order.serials.length > 0 ? formatSerials(order.serials) : order.quantity}</td>
      <td data-label="Amount">{formatPrice(order.amountMinor, order.currency)}</td>
      <td data-label="Status">
        <OrderStatusBadge status={order.status} />
      </td>
      <td data-label="Payment">{order.paymentStatus}</td>
      <td data-label="Created">{formatInstant(order.createdAt)}</td>
    </tr>
  );
}
