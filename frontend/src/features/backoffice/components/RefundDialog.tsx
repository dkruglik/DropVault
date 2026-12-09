import { useRefundAction } from '../hooks/useOrders';
import { ConfirmDialog } from './ConfirmDialog';

export type RefundAction = 'refund' | 'retry';

/** D23 manual refund of a confirmed order, or F8 retry of a `refund_failed` one. `onDone` runs after success or Cancel. */
export function RefundDialog({ orderId, action, onDone }: { orderId: string; action: RefundAction; onDone: () => void }) {
  const mutation = useRefundAction(orderId, action);
  const retry = action === 'retry';
  return (
    <ConfirmDialog
      title={retry ? 'Retry this refund?' : 'Refund this order?'}
      confirmLabel={retry ? 'Retry refund' : 'Refund'}
      pending={mutation.isPending}
      error={mutation.error}
      onConfirm={() => mutation.mutate(undefined, { onSuccess: onDone })}
      onCancel={onDone}
    >
      <p>
        {retry
          ? 'The provider is asked to return the payment again, starting a fresh set of attempts.'
          : 'The payment is returned through the provider. The purchased units stay sold and are not returned to stock.'}
      </p>
    </ConfirmDialog>
  );
}
