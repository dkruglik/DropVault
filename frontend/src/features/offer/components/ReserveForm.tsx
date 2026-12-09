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
}

const toCell = (unit: UnitView): SerialCell => ({
  serial: unit.serial,
  state: unit.mine ? 'mine' : unit.status,
});

interface QuantityProps {
  numbered: boolean;
  selected: readonly number[];
  count: number;
  cap: number;
  limit: number;
  onQuantity: (value: number) => void;
}

function QuantityOrSelection({ numbered, selected, count, cap, limit, onQuantity }: QuantityProps) {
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
      allowDecimal={false}
      allowNegative={false}
      value={count}
      onChange={(v) => onQuantity(typeof v === 'number' ? v : 1)}
      description={`Up to ${cap} per reservation; limit ${limit} per player.`}
    />
  );
}

interface Selection {
  cells: SerialCell[];
  selected: number[];
  cap: number;
  count: number;
  pick: (serials: number[]) => void;
  setQuantity: (n: number) => void;
}

function useSelection(offer: OfferDto, available: number | null, units: readonly UnitView[] | undefined): Selection {
  const [picked, setPicked] = useState<number[]>([]);
  const [quantity, setQuantity] = useState<number>(1);
  const cells = (units ?? []).map(toCell);
  // A serial someone else took since the last poll drops out of the selection.
  // Only free serials can be chosen: the picker allows `mine`, but a held serial is not a new reservation.
  const free = new Set(cells.filter((c) => c.state === 'free').map((c) => c.serial));
  const selected = picked.filter((s) => free.has(s));
  const cap = Math.max(1, Math.min(MAX_RESERVATION_QUANTITY, offer.perPlayerLimit, available ?? MAX_RESERVATION_QUANTITY));
  const count = selected.length > 0 ? selected.length : Math.min(quantity, cap);
  const pick = (next: number[]): void => setPicked(next.filter((n) => free.has(n)));
  return { cells, selected, cap, count, pick, setQuantity };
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

export function ReserveForm({ offer, open, available, units, pending, error, onReserve }: ReserveFormProps) {
  const [recipient, setRecipient] = useState('');
  const hintId = useId();
  const numbered = offer.stockType === 'numbered';
  const { cells, selected, cap, count, pick, setQuantity } = useSelection(offer, available, units);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    // aria-disabled keeps the button focusable (and its hint readable), so the guard lives here.
    if (!open || pending) return;
    onReserve(buildRequest(offer.id, count, selected, recipient));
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
        count={count}
        cap={cap}
        limit={offer.perPlayerLimit}
        onQuantity={setQuantity}
      />
      <RecipientField value={recipient} onChange={setRecipient} />
      <DvButton
        type="submit"
        loading={pending}
        aria-disabled={!open || pending}
        data-disabled={!open || undefined}
        aria-describedby={!open ? hintId : undefined}
      >
        {numbered && selected.length === 0 ? 'Reserve any available' : 'Reserve'}
      </DvButton>
      {!open ? (
        <p id={hintId} className={classes.hint}>
          Reservations open while the drop is live.
        </p>
      ) : null}
      {error === null || error === undefined ? null : <ErrorAlert>{describeError(error)}</ErrorAlert>}
    </form>
  );
}
