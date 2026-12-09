import { AdminOrdersQuerySchema, OrderStatusSchema, type OrderStatus } from '@dropvault/shared';
import { Link, useSearchParams } from 'react-router';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { useAdminOrders } from '../hooks/useOrders';
import { OrdersFilters } from './OrdersFilters';
import { OrdersTable } from './OrdersTable';
import { Pager } from './Pager';
import classes from './backoffice.module.css';

/** The filters live in the URL (`status`, `offerId`, `page`), so a filtered list can be linked and reloaded. */
export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const parsed = OrderStatusSchema.safeParse(params.get('status'));
  const status: OrderStatus | undefined = parsed.success ? parsed.data : undefined;
  const offerParsed = AdminOrdersQuerySchema.shape.offerId.safeParse(params.get('offerId') ?? undefined);
  const offerId = offerParsed.success ? offerParsed.data : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const { data, error, isPending } = useAdminOrders({ page, ...(status === undefined ? {} : { status }), ...(offerId === undefined ? {} : { offerId }) });

  const update = (changes: Record<string, string | null>): void => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    setParams(next);
  };

  return (
    <section className={classes.page} aria-labelledby="orders-heading">
      <div className={classes.heading}>
        <h1 id="orders-heading">Orders</h1>
        <Link to="/admin">Back to drops</Link>
      </div>
      <OrdersFilters status={status} offerId={offerId} onChange={update} />
      {isPending ? <p role="status">Loading orders…</p> : null}
      {error !== null && data === undefined ? (
        <p role="alert">
          {describeError(error)} {errorReference(error)}
        </p>
      ) : null}
      {data?.orders.length === 0 ? (
        <p>
          No orders match these filters.{' '}
          {page > 1 && data.total > 0 ? (
            <button type="button" className={classes.linkButton} onClick={() => update({ page: null })}>
              Back to page 1
            </button>
          ) : null}
        </p>
      ) : null}
      {data !== undefined && data.orders.length > 0 ? <OrdersTable orders={data.orders} /> : null}
      <Pager page={page} pages={data === undefined ? 1 : Math.ceil(data.total / data.pageSize)} onPage={(p) => update({ page: String(p) })} />
    </section>
  );
}
