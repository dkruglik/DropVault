import { MAX_RESERVATION_QUANTITY, type OfferDto, type ReserveRequest, type UnitView } from '@dropvault/shared';
import { useId, useState, type FormEvent } from 'react';
import { DvButton, DvNumberInput, DvTextInput, SerialPicker, type SerialCell } from '../../../shared/ds';
import { ErrorAlert } from '../../../shared/components/ErrorAlert';
import { describeError } from '../../../shared/lib/error-messages';
import classes from './offer.module.css';

export interface ReserveFormProps {
  offer: OfferDto;
  /** Display state after merging fresh stock; only `live` can be reserved. */
  open: boolean;
  available: number | null;
  units: readonly UnitView[] | undefined;
  pending: boolean;
  error: unknown;
  onReserve: (request: ReserveRequest) => void;
  /** The local check refused the quantity: an older server error would otherwise stay next to the new one. */
  onInvalid: () => void;
}

const toCell = (unit: UnitView): SerialCell => ({
  serial: unit.serial,
  state: unit.mine ? 'mine' : unit.status,
});

interface QuantityProps {
  numbered: boolean;
  selected: readonly number[];
  quantity: number | '';
  cap: number;
  limit: number;
  error: string | null;
  onQuantity: (value: number | '') => void;
}

/** Result of checking the typed quantity: the count to reserve, or the message to show. */
type CountCheck = { ok: true; count: number } | { ok: false; message: string };

/** The typed quantity, or why it cannot be reserved. Not clamped: reserving fewer than asked would surprise. */
function checkQuantity(quantity: number | '', cap: number): CountCheck {
  if (quantity === '' || !Number.isInteger(quantity) || quantity < 1) return { ok: false, message: 'Enter a quantity of at least 1.' };
  if (quantity > cap) return { ok: false, message: `You can reserve at most ${cap} here.` };
  return { ok: true, count: quantity };
}

function QuantityOrSelection({ numbered, selected, quantity, cap, limit, error, onQuantity }: QuantityProps) {
  if (selected.length > 0) {
    return (
      <p>
        {selected.length} {selected.length === 1 ? 'serial' : 'serials'} selected: {selected.join(', ')}
      </p>
    );
  }
  return (
    <DvNumberInput
      label={numbered ? 'Or any available: quantity' : 'Quantity'}
      name="quantity"
      min={1}
      max={cap}
      clampBehavior="none"
      allowDecimal={false}
      allowNegative={false}
      value={quantity}
      onChange={(v) => onQuantity(typeof v === 'number' ? v : '')}
      description={`Up to ${cap} per reservation; limit ${limit} per player.`}
      error={error}
    />
  );
}

interface Selection {
  cells: SerialCell[];
  selected: number[];
  cap: number;
  quantity: number | '';
  quantityMessage: string | null;
  pick: (serials: number[]) => void;
  setQuantity: (n: number | '') => void;
  /** On submit: shows the quantity error from now on, and returns the count to reserve or the reason not to. */
  checkForSubmit: () => CountCheck;
}

function useSelection(offer: OfferDto, available: number | null, units: readonly UnitView[] | undefined): Selection {
  const [picked, setPicked] = useState<number[]>([]);
  const [quantity, setQuantityValue] = useState<number | ''>(1);
  // Only whether to show the error is stored; its text is derived, so a poll that lowers `cap` updates it.
  const [checked, setChecked] = useState(false);
  const cells = (units ?? []).map(toCell);
  // A serial someone else took since the last poll drops out of the selection.
  // Only free serials can be chosen: the picker allows `mine`, but a held serial is not a new reservation.
  const free = new Set(cells.filter((c) => c.state === 'free').map((c) => c.serial));
  const selected = picked.filter((s) => free.has(s));
  const cap = Math.max(1, Math.min(MAX_RESERVATION_QUANTITY, offer.perPlayerLimit, available ?? MAX_RESERVATION_QUANTITY));
  const pick = (next: number[]): void => setPicked(next.filter((n) => free.has(n)));
  const setQuantity = (value: number | ''): void => {
    setQuantityValue(value);
    setChecked(false);
  };
  const quantityCheck = checkQuantity(quantity, cap);
  const checkForSubmit = (): CountCheck => {
    if (selected.length > 0) return { ok: true, count: selected.length };
    setChecked(true);
    return quantityCheck;
  };
  const quantityMessage = checked && !quantityCheck.ok ? quantityCheck.message : null;
  return { cells, selected, cap, quantity, quantityMessage, pick, setQuantity, checkForSubmit };
}

function buildRequest(offerId: string, quantity: number, serials: number[], recipient: string): ReserveRequest {
  const handle = recipient.trim();
  return {
    offerId,
    quantity,
    ...(serials.length > 0 ? { serials } : {}),
    ...(handle === '' ? {} : { recipientHandle: handle }),
  };
}

function RecipientField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <DvTextInput
      label="Gift to another player (optional)"
      name="recipientHandle"
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      description="Enter their handle. It counts toward their limit."
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
    />
  );
}

function ReserveButton({ open, pending, anyAvailable }: { open: boolean; pending: boolean; anyAvailable: boolean }) {
  const hintId = useId();
  return (
    <>
      <DvButton
        type="submit"
        loading={pending}
        aria-disabled={!open || pending}
        data-disabled={!open || undefined}
        aria-describedby={!open ? hintId : undefined}
      >
        {anyAvailable ? 'Reserve any available' : 'Reserve'}
      </DvButton>
      {!open ? (
        <p id={hintId} className={classes.hint}>
          Reservations open while the drop is live.
        </p>
      ) : null}
    </>
  );
}

export function ReserveForm({ offer, open, available, units, pending, error, onReserve, onInvalid }: ReserveFormProps) {
  const [recipient, setRecipient] = useState('');
  const numbered = offer.stockType === 'numbered';
  const { cells, selected, cap, quantity, quantityMessage, pick, setQuantity, checkForSubmit } = useSelection(offer, available, units);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    // aria-disabled keeps the button focusable (and its hint readable), so the guard lives here.
    if (!open || pending) return;
    const check = checkForSubmit();
    if (check.ok) onReserve(buildRequest(offer.id, check.count, selected, recipient));
    else onInvalid();
  };

  return (
    <form className={classes.form} aria-labelledby="reserve-heading" onSubmit={submit}>
      <h2 id="reserve-heading">Reserve</h2>
      {numbered ? (
        <SerialPicker
          label="Serial numbers"
          cells={cells}
          selected={selected}
          onSelectionChange={pick}
          maxSelection={Math.min(MAX_RESERVATION_QUANTITY, offer.perPlayerLimit)}
        />
      ) : null}
      <QuantityOrSelection
        numbered={numbered}
        selected={selected}
        quantity={quantity}
        cap={cap}
        limit={offer.perPlayerLimit}
        error={quantityMessage}
        onQuantity={setQuantity}
      />
      <RecipientField value={recipient} onChange={setRecipient} />
      <ReserveButton open={open} pending={pending} anyAvailable={numbered && selected.length === 0} />
      {error === null || error === undefined ? null : <ErrorAlert>{describeError(error)}</ErrorAlert>}
    </form>
  );
}
