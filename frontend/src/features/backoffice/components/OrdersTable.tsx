import type { AdminOrder } from '@dropvault/shared';
import { OrderRow } from './OrderRow';
import classes from './backoffice.module.css';

export function OrdersTable({ orders }: { orders: readonly AdminOrder[] }) {
  return (
    <div role="region" aria-labelledby="orders-heading" tabIndex={0} className={classes.tableWrap}>
      <table className={classes.table}>
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">Player</th>
            <th scope="col">Units</th>
            <th scope="col">Amount</th>
            <th scope="col">Status</th>
            <th scope="col">Payment</th>
            <th scope="col">Created</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <OrderRow key={order.id} order={order} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
