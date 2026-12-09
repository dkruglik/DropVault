import { Link, useNavigate, useParams } from 'react-router';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { useCancelReservation, useOffer, useReservation } from '../../offer/hooks/useOffer';
import { useCheckout } from '../hooks/useCheckout';
import { ReservationPanel } from './ReservationPanel';

export function ReservationPage() {
  const { id = '' } = useParams();
  const reservationQuery = useReservation(id);
  const offerId = reservationQuery.data?.reservation.offerId ?? '';
  const offerQuery = useOffer(offerId);
  const cancel = useCancelReservation();
  const checkout = useCheckout(id);
  const navigate = useNavigate();

  if (reservationQuery.isError) {
    return (
      <p role="alert">
        {describeError(reservationQuery.error)} {errorReference(reservationQuery.error)} <Link to="/">Back to drops</Link>
      </p>
    );
  }
  if (reservationQuery.data === undefined) return <p role="status">Loading reservation…</p>;
  const { reservation, serverNow } = reservationQuery.data;
  return (
    <ReservationPanel
      key={reservation.id}
      receivedAt={reservationQuery.dataUpdatedAt}
      reservation={reservation}
      serverNow={serverNow}
      {...(offerQuery.data === undefined ? {} : { offerTitle: offerQuery.data.offer.title })}
      checkout={checkout}
      cancelPending={cancel.isPending}
      cancelError={cancel.error}
      onCancel={() => cancel.mutate({ id, offerId }, { onSuccess: () => void navigate(`/offers/${offerId}`) })}
    />
  );
}
