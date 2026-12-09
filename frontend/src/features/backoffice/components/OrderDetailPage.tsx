import type { AdminOrderDetail } from '@dropvault/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { DvButton } from '../../../shared/ds';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { formatPrice } from '../../../shared/lib/format';
import { useAdminOrder } from '../hooks/useOrders';
import { formatInstant, formatSerials } from '../labels';
import { DeliveryTable } from './DeliveryTable';
import { OrderStatusBadge } from './OrderStatusBadge';
import { RefundDialog, type RefundAction as Action } from './RefundDialog';
import classes from './backoffice.module.css';

function Facts({ order }: { order: AdminOrderDetail }) {
  return (
    <dl className={classes.facts}>
      <dt>Drop</dt>
      <dd>
        <Link to={`/admin/orders?offerId=${order.offerId}`}>{order.offerTitle}</Link>
      </dd>
      <dt>Buyer</dt>
      <dd>{order.buyerHandle}</dd>
      {order.beneficiaryHandle === order.buyerHandle ? null : (
        <>
          <dt>Gift to</dt>
          <dd>{order.beneficiaryHandle}</dd>
        </>
      )}
      <dt>{order.serials.length > 0 ? 'Serials' : 'Quantity'}</dt>
      <dd>{order.serials.length > 0 ? formatSerials(order.serials) : order.quantity}</dd>
      <dt>Amount</dt>
      <dd>{formatPrice(order.amountMinor, order.currency)}</dd>
      <dt>Payment status</dt>
      <dd>{order.paymentStatus}</dd>
      <dt>Created</dt>
      <dd>{formatInstant(order.createdAt)}</dd>
      <dt>Paid at</dt>
      <dd>{formatInstant(order.paidAt)}</dd>
      <dt>Confirmed at</dt>
      <dd>{formatInstant(order.confirmedAt)}</dd>
      {order.refundReason === null ? null : (
        <>
          <dt>Refund reason</dt>
          <dd>{order.refundReason}</dd>
          <dt>Refund attempts</dt>
          <dd>{order.refundAttempts}</dd>
          <dt>Refunded at</dt>
          <dd>{formatInstant(order.refundedAt)}</dd>
        </>
      )}
    </dl>
  );
}

export function OrderDetailPage() {
  const { id = '' } = useParams();
  const { data: order, error, isPending } = useAdminOrder(id);
  const [action, setAction] = useState<Action | null>(null);

  return (
    <section className={classes.page} aria-labelledby="order-heading">
      <div className={classes.heading}>
        <h1 id="order-heading">Order</h1>
        <Link to="/admin/orders">Back to orders</Link>
      </div>
      {isPending ? <p role="status">Loading order…</p> : null}
      {error !== null ? (
        <p role="alert">
          {describeError(error)} {errorReference(error)}
        </p>
      ) : null}
      {order === undefined ? null : (
        <>
          <div>
            <OrderStatusBadge status={order.status} />
          </div>
          <Facts order={order} />
          <div className={classes.actions}>
            {order.status === 'confirmed' ? (
              <DvButton type="button" color="red" variant="default" onClick={() => setAction('refund')}>
                Refund order
              </DvButton>
            ) : null}
            {order.status === 'refund_failed' ? (
              <DvButton type="button" color="red" onClick={() => setAction('retry')}>
                Retry refund
              </DvButton>
            ) : null}
          </div>
          <DeliveryTable deliveries={order.deliveries} />
        </>
      )}
      {action === null ? null : <RefundDialog orderId={id} action={action} onDone={() => setAction(null)} />}
    </section>
  );
}
