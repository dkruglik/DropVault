import { OFFER_CATEGORIES, STOCK_TYPES } from '@dropvault/shared';
import { useGames } from '../../catalog/hooks/useCatalog';
import { FormField } from './FormField';
import type { DropForm } from './useDropForm';

const CATEGORY_LABELS: Record<(typeof OFFER_CATEGORIES)[number], string> = {
  currency_pack: 'Currency pack',
  skin: 'Skin',
  bundle: 'Bundle',
  battle_pass: 'Battle pass',
};

type FieldsProps = Pick<DropForm, 'bind' | 'errors'>;

/** What the drop is: game, title, category and stock type. */
export function DropIdentityFields({ bind, errors }: FieldsProps) {
  const games = useGames();
  return (
    <>
      <FormField field="gameId" label="Game" error={errors.gameId}>
        <select {...bind('gameId')}>
          <option value="">{games.isPending ? 'Loading games…' : 'Choose a game'}</option>
          {games.data?.games.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </FormField>
      <FormField field="title" label="Title" error={errors.title}>
        <input type="text" maxLength={120} autoComplete="off" {...bind('title')} />
      </FormField>
      <FormField field="category" label="Category" error={errors.category}>
        <select {...bind('category')}>
          {OFFER_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
      </FormField>
      <FormField field="stockType" label="Stock type" hint="Numbered drops sell individual serials, up to 1000." error={errors.stockType}>
        <select {...bind('stockType')}>
          {STOCK_TYPES.map((t) => (
            <option key={t} value={t}>
              {t === 'pooled' ? 'Pooled' : 'Numbered'}
            </option>
          ))}
        </select>
      </FormField>
    </>
  );
}

/** How it sells: units, price, limit and the sale window. */
export function DropSaleFields({ bind, errors }: FieldsProps) {
  return (
    <>
      <FormField field="totalUnits" label="Total units" error={errors.totalUnits}>
        <input type="number" inputMode="numeric" min={1} step={1} {...bind('totalUnits')} />
      </FormField>
      <FormField field="price" label="Price in USD" hint="In dollars, for example 19.99." error={errors.price}>
        <input type="text" inputMode="decimal" autoComplete="off" {...bind('price')} />
      </FormField>
      <FormField field="perPlayerLimit" label="Per-player limit" error={errors.perPlayerLimit}>
        <input type="number" inputMode="numeric" min={1} max={100} step={1} {...bind('perPlayerLimit')} />
      </FormField>
      <FormField field="opensAt" label="Opens at" error={errors.opensAt}>
        <input type="datetime-local" {...bind('opensAt')} />
      </FormField>
      <FormField field="endsAt" label="Ends at" error={errors.endsAt}>
        <input type="datetime-local" {...bind('endsAt')} />
      </FormField>
    </>
  );
}
