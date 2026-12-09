import { CreateDropRequestSchema, MAX_POOLED_TOTAL, MAX_SERIAL, type CreateDropRequest } from '@dropvault/shared';

export const FIELDS = ['gameId', 'title', 'category', 'stockType', 'totalUnits', 'price', 'perPlayerLimit', 'opensAt', 'endsAt'] as const;
export type FieldName = (typeof FIELDS)[number];
export type FormValues = Record<FieldName, string>;
export type FieldErrors = Partial<Record<FieldName, string>>;

export const EMPTY_FORM: FormValues = {
  gameId: '',
  title: '',
  category: 'currency_pack',
  stockType: 'pooled',
  totalUnits: '',
  price: '',
  perPlayerLimit: '1',
  opensAt: '',
  endsAt: '',
};

/** The request names the price `priceMinor`; the form field is the price in major units. */
const REQUEST_TO_FIELD: Record<string, FieldName> = { priceMinor: 'price' };

const PRICE = /^\d+(\.\d{1,2})?$/;

/** "19.99" to 1999 without floating point drift; anything else is NaN and fails the contract. */
export function toMinor(price: string): number {
  const text = price.trim();
  if (!PRICE.test(text)) return Number.NaN;
  const [whole = '0', cents = ''] = text.split('.');
  return Number(whole) * 100 + Number(cents.padEnd(2, '0'));
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** The `datetime-local` text a Date shows in the local zone. */
function toLocalText(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * `datetime-local` is wall-clock time in the admin's zone; the contract wants an offset instant. A time
 * inside a daylight-saving gap does not exist: the Date shifts it, so the round trip differs and we reject it.
 */
function toInstant(local: string): string {
  const time = Date.parse(local);
  if (Number.isNaN(time) || toLocalText(new Date(time)) !== local.slice(0, 16)) return '';
  return new Date(time).toISOString();
}

const GAP_MESSAGE = 'That local time does not exist (clocks change). Pick another time.';

function localTimeErrors(values: FormValues, now: number): FieldErrors {
  const errors: FieldErrors = {};
  for (const field of ['opensAt', 'endsAt'] as const) {
    if (values[field] !== '' && toInstant(values[field]) === '' && !Number.isNaN(Date.parse(values[field]))) errors[field] = GAP_MESSAGE;
  }
  const opens = Date.parse(values.opensAt);
  const ends = Date.parse(values.endsAt);
  if (errors.endsAt === undefined && !Number.isNaN(ends)) {
    if (ends <= now) errors.endsAt = 'The end time must be in the future.';
    else if (!Number.isNaN(opens) && ends <= opens) errors.endsAt = messageFor('endsAt', values);
  }
  return errors;
}

function messageFor(field: FieldName, values: FormValues): string {
  switch (field) {
    case 'gameId':
      return 'Choose a game.';
    case 'title':
      return 'Enter a title of 1 to 120 characters.';
    case 'category':
      return 'Choose a category.';
    case 'stockType':
      return 'Choose pooled or numbered.';
    case 'totalUnits':
      return values.stockType === 'numbered'
        ? `A numbered drop holds 1 to ${MAX_SERIAL} units.`
        : `Enter a whole number of units from 1 to ${MAX_POOLED_TOTAL}.`;
    case 'price':
      return 'Enter a price such as 19.99 (at most two decimals, above 0).';
    case 'perPlayerLimit':
      return 'Enter a whole number from 1 to 100.';
    case 'opensAt':
      return 'Choose when the drop opens.';
    case 'endsAt':
      return 'Choose an end time after the opening time.';
  }
}

export type BuildResult = { ok: true; request: CreateDropRequest } | { ok: false; errors: FieldErrors };

/** Validates with the same zod contract the server applies, so the two cannot drift. */
export function buildRequest(values: FormValues, now: number): BuildResult {
  const parsed = CreateDropRequestSchema.safeParse({
    gameId: values.gameId === '' ? Number.NaN : Number(values.gameId),
    title: values.title,
    category: values.category,
    stockType: values.stockType,
    totalUnits: values.totalUnits.trim() === '' ? Number.NaN : Number(values.totalUnits),
    priceMinor: toMinor(values.price),
    perPlayerLimit: values.perPlayerLimit.trim() === '' ? Number.NaN : Number(values.perPlayerLimit),
    opensAt: toInstant(values.opensAt),
    endsAt: toInstant(values.endsAt),
  });
  // zod skips its cross-field check while another field is invalid, so these run on their own.
  const errors = localTimeErrors(values, now);
  if (parsed.success && firstInvalid(errors) === null) return { ok: true, request: parsed.data };
  if (parsed.success) return { ok: false, errors };
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? '');
    const field = REQUEST_TO_FIELD[key] ?? (FIELDS as readonly string[]).find((f) => f === key);
    if (field !== undefined) errors[field as FieldName] ??= messageFor(field as FieldName, values);
  }
  return { ok: false, errors };
}

/** Field names from a `VALIDATION_FAILED` answer, mapped back onto the form's inputs. */
export function serverErrors(fields: readonly string[] | undefined, values: FormValues): FieldErrors {
  const errors: FieldErrors = {};
  for (const key of fields ?? []) {
    const field = REQUEST_TO_FIELD[key] ?? (FIELDS as readonly string[]).find((f) => f === key);
    if (field !== undefined) errors[field as FieldName] = messageFor(field as FieldName, values);
  }
  return errors;
}

export function firstInvalid(errors: FieldErrors): FieldName | null {
  return FIELDS.find((f) => errors[f] !== undefined) ?? null;
}
