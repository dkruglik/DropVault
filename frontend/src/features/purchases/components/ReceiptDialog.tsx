import { useEffect, useRef } from 'react';
import { DvButton } from '../../../shared/ds';
import { ReceiptView } from './ReceiptView';
import classes from './purchases.module.css';

/** A native modal `<dialog>`: the browser gives focus containment, Esc, inert page and focus return. */
export function ReceiptDialog({ receiptId, onClose }: { receiptId: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null || dialog.open) return;
    // jsdom (tests) has no showModal; browsers always do.
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }, []);
  // `closedby="any"` adds click-outside close (Chrome, Edge, Firefox); where unsupported, Esc and the Close button still work.
  return (
    <dialog ref={ref} className={classes.dialog} aria-labelledby="receipt-dialog-title" closedby="any" onClose={onClose}>
      <h2 id="receipt-dialog-title">Receipt</h2>
      <ReceiptView id={receiptId} inDialog />
      <DvButton type="button" autoFocus onClick={() => ref.current?.close()}>
        Close
      </DvButton>
    </dialog>
  );
}
