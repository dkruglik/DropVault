import { Link, useParams } from 'react-router';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { formatPrice } from '../../../shared/lib/format';
import { useOrder } from '../hooks/useOrder';
import classes from '../../offer/components/offer.module.css';
import { describeOrder } from '../../../shared/lib/orderMessages';

/** Where the provider sends the player back to; only the signed webhook decides the outcome (REQ-20). */
export function CheckoutResultPage() {
  const { orderId = '' } = useParams();
  const query = useOrder(orderId);

  if (query.isError && query.data === undefined) {
    return (
      <p role="alert">
        {describeError(query.error)} {errorReference(query.error)} <Link to="/purchases">My purchases</Link>
      </p>
    );
  }
  if (query.data === undefined) return <p role="status">Loading your order…</p>;

  const { order } = query.data;
  const message = describeOrder(order);
  return (
    <section className={classes.panel} aria-labelledby="result-heading">
      <h1 id="result-heading">Checkout result</h1>
      <div role="status">
        {message.urgent ? null : (
          <>
            <p>
              <strong>{message.title}</strong>
            </p>
            <p>{message.detail}</p>
          </>
        )}
        {query.checking ? <p>Checking your payment…</p> : null}
        {query.isError ? <p>Could not refresh; retrying</p> : null}
      </div>
      {message.urgent ? (
        <div role="alert" key={order.displayStatus}>
          <p>
            <strong>{message.title}</strong>
          </p>
          <p>{message.detail}</p>
        </div>
      ) : null}
      <p>
        {order.quantity} {order.quantity === 1 ? 'unit' : 'units'}, {formatPrice(order.amountMinor, order.currency)}
        {order.displayStatus === 'confirmed' && order.serials.length > 0 ? `. Serials ${order.serials.join(', ')}` : ''}
      </p>
      <div className={classes.actions}>
        {order.receiptId === null ? null : <Link to={`/receipts/${encodeURIComponent(order.receiptId)}`}>View receipt</Link>}
        <Link to="/purchases">My purchases</Link>
      </div>
    </section>
  );
}
