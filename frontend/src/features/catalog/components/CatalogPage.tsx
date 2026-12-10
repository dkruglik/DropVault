import type { OffersResponse } from '@dropvault/shared';
import { useDebouncedValue } from '@mantine/hooks';
import { useSearchParams } from 'react-router';
import { DvButton } from '../../../shared/ds';
import { ApiError } from '../../../shared/lib/api-client';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { parseFilters, toApiSearch, toSearchParams, type CatalogFilterState } from '../catalogParams';
import { useGames, useOffers } from '../hooks/useCatalog';
import { CatalogFilters } from './CatalogFilters';
import { OfferCard } from './OfferCard';
import classes from './catalog.module.css';

interface ResultsProps {
  data: OffersResponse;
  receivedAt: number;
  page: number;
  onPage: (page: number) => void;
}

function Results({ data, receivedAt, page, onPage }: ResultsProps) {
  const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
  return (
    <>
      <p role="status">{data.total === 0 ? 'No drops match these filters.' : `${data.total} ${data.total === 1 ? 'drop' : 'drops'}`}</p>
      <ul className={classes.grid}>
        {data.items.map((offer) => (
          <OfferCard key={offer.id} offer={offer} serverNow={data.serverNow} receivedAt={receivedAt} />
        ))}
      </ul>
      <nav className={classes.pager} aria-label="Pages">
        <DvButton variant="default" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </DvButton>
        <span>
          Page {data.page} of {lastPage}
        </span>
        <DvButton variant="default" disabled={page >= lastPage} onClick={() => onPage(page + 1)}>
          Next
        </DvButton>
      </nav>
    </>
  );
}

/** The search text reaches the API once typing pauses: each keystroke would cost a rate-limited, uncached request. */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * A 429 here is a per-IP limit, not a login lockout, so the login wording would mislead. With the current results on
 * screen only their refresh is paused; on a new search or filter there are no results for it yet, which an empty or
 * stale list must not suggest.
 */
function describeCatalogError(error: unknown, showingCurrentResults: boolean): string {
  if (!(error instanceof ApiError && error.code === 'RATE_LIMITED')) return describeError(error);
  return showingCurrentResults
    ? 'Live updates are paused for a moment and resume on their own.'
    : 'Too many searches in a short time. Wait a moment and try again.';
}

export function CatalogPage() {
  const [params, setParams] = useSearchParams();
  const filters = parseFilters(params);
  const [debouncedQ] = useDebouncedValue(filters.q, SEARCH_DEBOUNCE_MS);
  const search = toApiSearch({ ...filters, q: debouncedQ });
  const games = useGames();
  const offers = useOffers(search);
  const update = (next: CatalogFilterState): void => setParams(toSearchParams(next), { replace: true });
  const data = offers.data;

  return (
    <div className={classes.layout}>
      <CatalogFilters games={games.data?.games ?? []} value={filters} onChange={update} />
      <section aria-labelledby="catalog-heading">
        <h1 id="catalog-heading">Drops</h1>
        {offers.isError ? (
          <p role="alert">
            {describeCatalogError(offers.error, data !== undefined && !offers.isPlaceholderData)} {errorReference(offers.error)}
          </p>
        ) : null}
        {data === undefined ? (
          offers.isError ? null : (
            <p role="status">Loading drops…</p>
          )
        ) : (
          <Results data={data} receivedAt={offers.dataUpdatedAt} page={filters.page} onPage={(page) => update({ ...filters, page })} />
        )}
      </section>
    </div>
  );
}
