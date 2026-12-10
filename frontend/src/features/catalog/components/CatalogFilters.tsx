import { DROP_STATES, MAX_SEARCH_LENGTH, OFFER_CATEGORIES, OFFER_SORTS, type Game } from '@dropvault/shared';
import { useState } from 'react';
import { DateTimeRangeFilter, DvButton, DvMultiSelect, DvRangeSlider, DvSelect, DvTextInput } from '../../../shared/ds';
import { STATE_LABEL } from '../../offer/dropState';
import { DEFAULT_SORT, type CatalogFilterState } from '../catalogParams';
import classes from './catalog.module.css';

export const PRICE_SLIDER_MAX = 50_000;
const PRICE_STEP = 500;

const CATEGORY_LABEL: Record<(typeof OFFER_CATEGORIES)[number], string> = {
  currency_pack: 'Currency pack',
  skin: 'Skin',
  bundle: 'Bundle',
  battle_pass: 'Battle pass',
};
const SORT_LABEL: Record<(typeof OFFER_SORTS)[number], string> = {
  opens_at_asc: 'Opening soonest',
  opens_at_desc: 'Opening latest',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
  title_asc: 'Title A–Z',
};

export interface CatalogFiltersProps {
  games: readonly Game[];
  value: CatalogFilterState;
  /** Every change goes through here; the page writes it to the URL and resets paging. */
  onChange: (next: CatalogFilterState) => void;
}

type SetFilters = (patch: Partial<CatalogFilterState>) => void;

function SelectFilters({ value, set }: { value: CatalogFilterState; set: SetFilters }) {
  return (
    <>
      <DvSelect
        label="Category"
        data={OFFER_CATEGORIES.map((c) => ({
          value: c,
          label: CATEGORY_LABEL[c],
        }))}
        value={value.category}
        onChange={(category) =>
          set({
            category: OFFER_CATEGORIES.find((c) => c === category) ?? null,
          })
        }
      />
      <DvSelect
        label="Drop state"
        data={DROP_STATES.map((s) => ({ value: s, label: STATE_LABEL[s] }))}
        value={value.state}
        onChange={(state) => set({ state: DROP_STATES.find((s) => s === state) ?? null })}
      />
      <DvSelect
        label="Sort by"
        clearable={false}
        data={OFFER_SORTS.map((s) => ({ value: s, label: SORT_LABEL[s] }))}
        value={value.sort}
        onChange={(sort) => set({ sort: OFFER_SORTS.find((s) => s === sort) ?? DEFAULT_SORT })}
      />
    </>
  );
}

export function CatalogFilters({ games, value, onChange }: CatalogFiltersProps) {
  const set: SetFilters = (patch) => onChange({ ...value, ...patch, page: 1 });
  const reset = (): void =>
    onChange({
      ...value,
      q: '',
      gameIds: [],
      category: null,
      state: null,
      priceMin: null,
      priceMax: null,
      opensFrom: null,
      opensTo: null,
      sort: DEFAULT_SORT,
      page: 1,
    });

  return (
    <search>
      <form className={classes.filters} aria-label="Filter drops" onSubmit={(e) => e.preventDefault()}>
        <DvTextInput
          label="Search"
          type="search"
          name="q"
          value={value.q}
          maxLength={MAX_SEARCH_LENGTH}
          autoComplete="off"
          enterKeyHint="search"
          onChange={(e) => set({ q: e.currentTarget.value })}
        />
        <DvMultiSelect
          label="Games"
          data={games.map((g) => ({ value: String(g.id), label: g.name }))}
          value={value.gameIds}
          onChange={(gameIds) => set({ gameIds })}
        />
        <SelectFilters value={value} set={set} />
        <PriceFilter min={value.priceMin} max={value.priceMax} onCommit={(priceMin, priceMax) => set({ priceMin, priceMax })} />
        <DateTimeRangeFilter
          label="Opening time"
          value={{ from: value.opensFrom, to: value.opensTo }}
          onChange={({ from, to }) => set({ opensFrom: from, opensTo: to })}
        />
        <DvButton type="button" variant="default" onClick={reset}>
          Clear filters
        </DvButton>
      </form>
    </search>
  );
}

const money = (minor: number): string => `$${(minor / 100).toFixed(0)}`;

interface PriceFilterProps {
  min: number | null;
  max: number | null;
  onCommit: (min: number | null, max: number | null) => void;
}

/** Drag updates a local value; the URL changes once, when the thumb is released. */
function PriceFilter({ min, max, onCommit }: PriceFilterProps) {
  const committed: [number, number] = [min ?? 0, max ?? PRICE_SLIDER_MAX];
  const [draft, setDraft] = useState<[number, number] | null>(null);
  const shown = draft ?? committed;
  return (
    <div>
      <DvRangeSlider
        label="Price"
        min={0}
        max={PRICE_SLIDER_MAX}
        step={PRICE_STEP}
        value={shown}
        onChange={setDraft}
        onChangeEnd={([lo, hi]) => {
          setDraft(null);
          onCommit(lo === 0 ? null : lo, hi === PRICE_SLIDER_MAX ? null : hi);
        }}
      />
      <p className={classes.hint}>
        {money(shown[0])} – {shown[1] === PRICE_SLIDER_MAX ? `${money(PRICE_SLIDER_MAX)}+` : money(shown[1])}
      </p>
    </div>
  );
}
