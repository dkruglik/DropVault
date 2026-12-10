import { DROP_STATES, MAX_SEARCH_LENGTH, OFFER_CATEGORIES, OFFER_SORTS, type DropStateName, type OfferCategory, type OfferSort } from '@dropvault/shared';

/** URL is the filter state (rule 30: URL state), so a filtered catalog can be shared and reloaded. */
export interface CatalogFilterState {
  q: string;
  gameIds: string[];
  category: OfferCategory | null;
  state: DropStateName | null;
  priceMin: number | null;
  priceMax: number | null;
  opensFrom: string | null;
  opensTo: string | null;
  sort: OfferSort;
  page: number;
}

export const DEFAULT_SORT: OfferSort = 'opens_at_asc';

const pick = <T extends string>(values: readonly T[], raw: string | null): T | null => values.find((v) => v === raw) ?? null;

function intOrNull(raw: string | null, min: number): number | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min ? n : null;
}

function instantOrNull(raw: string | null): string | null {
  return raw !== null && !Number.isNaN(Date.parse(raw)) ? raw : null;
}

/**
 * The API refuses control characters and more than MAX_SEARCH_LENGTH characters with a 400, which every 2 s poll
 * would repeat. A pasted tab or a `?q=%07` link becomes a space instead, and an over-long link is cut.
 */
function searchText(raw: string | null): string {
  return (raw ?? '').replace(/\p{Cc}/gu, ' ').slice(0, MAX_SEARCH_LENGTH);
}

export function parseFilters(params: URLSearchParams): CatalogFilterState {
  return {
    q: searchText(params.get('q')),
    gameIds: params.getAll('gameIds').filter((id) => /^\d+$/.test(id)),
    category: pick(OFFER_CATEGORIES, params.get('category')),
    state: pick(DROP_STATES, params.get('state')),
    priceMin: intOrNull(params.get('priceMin'), 0),
    priceMax: intOrNull(params.get('priceMax'), 0),
    opensFrom: instantOrNull(params.get('opensFrom')),
    opensTo: instantOrNull(params.get('opensTo')),
    sort: pick(OFFER_SORTS, params.get('sort')) ?? DEFAULT_SORT,
    page: intOrNull(params.get('page'), 1) ?? 1,
  };
}

/**
 * Defaults are left out so the URL only carries what the player chose. `q` is kept as typed: the input reads
 * its value back from the URL, so trimming here would swallow the space between two words.
 */
export function toSearchParams(filters: CatalogFilterState): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim() !== '') params.set('q', filters.q);
  for (const id of filters.gameIds) params.append('gameIds', id);
  if (filters.category !== null) params.set('category', filters.category);
  if (filters.state !== null) params.set('state', filters.state);
  if (filters.priceMin !== null) params.set('priceMin', String(filters.priceMin));
  if (filters.priceMax !== null) params.set('priceMax', String(filters.priceMax));
  if (filters.opensFrom !== null) params.set('opensFrom', filters.opensFrom);
  if (filters.opensTo !== null) params.set('opensTo', filters.opensTo);
  if (filters.sort !== DEFAULT_SORT) params.set('sort', filters.sort);
  if (filters.page > 1) params.set('page', String(filters.page));
  return params;
}

/** The query string sent to the API: same as the URL, with the search text trimmed. */
export function toApiSearch(filters: CatalogFilterState): string {
  return toSearchParams({ ...filters, q: filters.q.trim() }).toString();
}
