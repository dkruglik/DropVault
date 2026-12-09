import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { DvButton } from '../../../shared/ds';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import classes from './backoffice.module.css';

export interface ConfirmDialogProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  pending: boolean;
  error: unknown;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Opens the dialog as a modal, focuses Cancel, and returns focus to the opener on unmount. */
function useModalOpen(ref: RefObject<HTMLDialogElement | null>): void {
  // Read during the first render, before Cancel takes focus.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return undefined;
    if (!dialog.open) {
      // jsdom (tests) has no showModal; browsers always do.
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    dialog.querySelector<HTMLElement>('[data-cancel]')?.focus();
    return () => opener?.focus();
  }, [opener, ref]);
}

/**
 * A native modal `<dialog>` for a state-changing admin action: the browser gives the inert page, focus
 * containment and Esc. The parent unmounts the dialog instead of closing it, so the browser's own focus
 * return does not run; this component returns focus to the opener itself. Cancel takes focus (the safe
 * action). While the request is pending, Esc, Cancel and a second confirm are ignored.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useModalOpen(ref);
  const busy = useRef(false);
  const { onCancel, pending } = props;

  useEffect(() => {
    if (!pending) busy.current = false;
  }, [pending]);

  const confirm = (): void => {
    if (busy.current || pending) return;
    busy.current = true;
    props.onConfirm();
  };

  return (
    <dialog
      ref={ref}
      className={classes.dialog}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (pending) e.preventDefault();
      }}
      onClose={() => {
        if (!pending) onCancel();
      }}
    >
      <h2 id={titleId}>{props.title}</h2>
      {props.children}
      {props.error === null || props.error === undefined ? null : (
        <p role="alert">
          {describeError(props.error)} {errorReference(props.error)}
        </p>
      )}
      <div className={classes.dialogActions}>
        <DvButton type="button" variant="default" data-cancel disabled={pending} onClick={onCancel}>
          Cancel
        </DvButton>
        <DvButton type="button" color="red" loading={pending} onClick={confirm}>
          {props.confirmLabel}
        </DvButton>
      </div>
    </dialog>
  );
}
