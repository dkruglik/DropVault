import type { OfferDto } from '@dropvault/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Countdown, DvCard, StockMeter } from '../../../shared/ds';
import { formatPrice } from '../../../shared/lib/format';
import { DropStateBadge } from '../../offer/components/DropStateBadge';
import { OFFERS_KEY } from '../../../shared/lib/polling';
import classes from './catalog.module.css';

export function OfferCard({ offer, serverNow, receivedAt }: { offer: OfferDto; serverNow: string; receivedAt: number }) {
  const queryClient = useQueryClient();
  // The list is polled as a whole, so `state` and `remaining` are already fresh (D29: state comes from the server).
  const state = offer.state;
  const counters = { available: offer.remaining, reserved: 0, sold: offer.totalUnits - offer.remaining };
  const refreshList = (): void => void queryClient.invalidateQueries({ queryKey: [OFFERS_KEY] });

  return (
    <li>
      <DvCard className={classes.card}>
        <h2 className={classes.cardTitle}>
          <Link to={`/offers/${offer.id}`}>{offer.title}</Link>
        </h2>
        <p className={classes.meta}>
          {offer.game.name} · {formatPrice(offer.priceMinor, offer.currency)}
        </p>
        <DropStateBadge state={state} paused={offer.paused} />
        {state === 'upcoming' ? (
          <p className={classes.meta}>
            <span aria-hidden="true">Opens in </span>
            <Countdown target={offer.opensAt} serverNow={serverNow} receivedAt={receivedAt} label="Opens in" onExpire={refreshList} />
          </p>
        ) : null}
        {state === 'live' ? (
          <p className={classes.meta}>
            <span aria-hidden="true">Ends in </span>
            <Countdown target={offer.endsAt} serverNow={serverNow} receivedAt={receivedAt} label="Ends in" onExpire={refreshList} />
          </p>
        ) : null}
        <StockMeter {...counters} />
      </DvCard>
    </li>
  );
}
