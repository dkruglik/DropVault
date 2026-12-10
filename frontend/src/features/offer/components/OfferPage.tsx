import type { DropStateName, OfferDto } from '@dropvault/shared';
import { useNavigate, useParams, Link, useLocation } from 'react-router';
import { Countdown, StockMeter } from '../../../shared/ds';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { useSession } from '../../auth/hooks/useSession';
import { formatPrice } from '../../../shared/lib/format';
import { displayState } from '../dropState';
import { useOffer, useReserve } from '../hooks/useOffer';
import { useLiveStock, useLiveUnits } from '../hooks/useLiveStock';
import { DropStateBadge } from './DropStateBadge';
import { ReserveForm } from './ReserveForm';
import classes from './offer.module.css';

interface SummaryProps {
  offer: OfferDto;
  state: DropStateName;
  counters: { available: number; reserved: number; sold: number };
  clock: string;
  receivedAt: number;
}

function LoadError({ error }: { error: unknown }) {
  return (
    <p role="alert">
      {describeError(error)} {errorReference(error)} <Link to="/">Back to drops</Link>
    </p>
  );
}

function OfferSummary({ offer, state, counters, clock, receivedAt }: SummaryProps) {
  return (
    <>
      <p>
        <Link to="/">← All drops</Link>
      </p>
      <h1 id="offer-title">{offer.title}</h1>
      <p className={classes.meta}>
        {offer.game.name} · {formatPrice(offer.priceMinor, offer.currency)} · limit {offer.perPlayerLimit} per player
      </p>
      <DropStateBadge state={state} paused={offer.paused} />
      {state === 'upcoming' ? (
        <p>
          <span aria-hidden="true">Opens in </span>
          <Countdown target={offer.opensAt} serverNow={clock} receivedAt={receivedAt} label="Opens in" />
        </p>
      ) : null}
      {state === 'live' ? (
        <p>
          <span aria-hidden="true">Ends in </span>
          <Countdown target={offer.endsAt} serverNow={clock} receivedAt={receivedAt} label="Ends in" />
        </p>
      ) : null}
      <StockMeter {...counters} />
    </>
  );
}

export function OfferPage() {
  const { id = '' } = useParams();
  const offerQuery = useOffer(id);
  const stockQuery = useLiveStock(id);
  const numbered = offerQuery.data?.offer.stockType === 'numbered';
  const unitsQuery = useLiveUnits(id, numbered);
  const reserve = useReserve();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useSession();

  if (offerQuery.isError) return <LoadError error={offerQuery.error} />;
  if (offerQuery.data === undefined) return <p role="status">Loading drop…</p>;

  const { offer, serverNow } = offerQuery.data;
  const stock = stockQuery.data;
  const state = displayState(offer, stock);
  const counters = stock ?? { available: offer.remaining, reserved: 0, sold: offer.totalUnits - offer.remaining };
  const open = state === 'live' && !offer.paused;
  const clock = stock?.serverNow ?? serverNow;
  const receivedAt = stock === undefined ? offerQuery.dataUpdatedAt : stockQuery.dataUpdatedAt;

  return (
    <article className={classes.page} aria-labelledby="offer-title">
      <OfferSummary offer={offer} state={state} counters={counters} clock={clock} receivedAt={receivedAt} />
      {user === null ? (
        <p>
          <Link to="/login" state={{ from: location.pathname }}>
            Sign in to reserve
          </Link>
        </p>
      ) : (
        <ReserveForm
          offer={offer}
          open={open}
          available={stock?.available ?? null}
          units={unitsQuery.data?.units}
          pending={reserve.isPending}
          error={reserve.error}
          onReserve={(request) =>
            reserve.mutate(request, {
              onSuccess: (result) => void navigate(`/reservations/${result.reservationId}`),
            })
          }
          onInvalid={() => reserve.reset()}
        />
      )}
    </article>
  );
}
