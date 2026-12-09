import type { ReservationDto } from '@dropvault/shared';
import { useState } from 'react';
import { Countdown, DvButton } from '../../../shared/ds';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import type { CheckoutController } from '../hooks/useCheckout';
import classes from '../../offer/components/offer.module.css';

export interface ReservationPanelProps {
  reservation: ReservationDto;
  /** Server time when `reservation` was read; the countdown derives the device clock offset from it. */
  serverNow: string;
  /** Device time (ms) when `serverNow` was read. */
  receivedAt?: number;
  offerTitle?: string;
  checkout: CheckoutController;
  onCancel: () => void;
  cancelPending: boolean;
  cancelError: unknown;
}

interface ActionsProps {
  expired: boolean;
  providerDown: boolean;
  checkout: CheckoutController;
  onCancel: () => void;
  cancelPending: boolean;
}

function PanelActions({ expired, providerDown, checkout, onCancel, cancelPending }: ActionsProps) {
  return (
    <div className={classes.actions}>
      {providerDown && !expired ? (
        <DvButton onClick={checkout.start} loading={checkout.isPending}>
          Try again
        </DvButton>
      ) : (
        <DvButton onClick={checkout.start} disabled={expired || checkout.isPending} loading={checkout.isPending}>
          Checkout
        </DvButton>
      )}
      {expired ? null : (
        <DvButton variant="default" onClick={onCancel} disabled={cancelPending || checkout.isPending}>
          Cancel reservation
        </DvButton>
      )}
    </div>
  );
}

export function ReservationPanel({
  reservation,
  serverNow,
  receivedAt,
  offerTitle,
  checkout,
  onCancel,
  cancelPending,
  cancelError,
}: ReservationPanelProps) {
  const [elapsed, setElapsed] = useState(false);
  const expired = elapsed || reservation.status !== 'active';
  const providerDown = checkout.error?.code === 'PROVIDER_UNAVAILABLE';

  return (
    <section className={classes.panel} aria-labelledby="reservation-heading">
      <h1 id="reservation-heading">Your reservation{offerTitle === undefined ? '' : `: ${offerTitle}`}</h1>
      <p>
        {reservation.quantity} {reservation.quantity === 1 ? 'unit' : 'units'}
        {reservation.serials === undefined ? '' : `, serials ${reservation.serials.join(', ')}`}
      </p>
      {expired ? (
        <p role="alert">This reservation has expired. The units are back in the drop.</p>
      ) : (
        <p>
          <span aria-hidden="true">Time left to pay </span>
          <Countdown
            target={reservation.expiresAt}
            serverNow={serverNow}
            {...(receivedAt === undefined ? {} : { receivedAt })}
            label="Time left to pay:"
            onExpire={() => setElapsed(true)}
          />
        </p>
      )}
      {checkout.error === null ? null : (
        <p role="alert">
          {providerDown ? 'The payment provider is unavailable. Your reservation is still held.' : describeError(checkout.error)}{' '}
          {errorReference(checkout.error)}
        </p>
      )}
      <PanelActions expired={expired} providerDown={providerDown} checkout={checkout} onCancel={onCancel} cancelPending={cancelPending} />
      {cancelError === null || cancelError === undefined ? null : <p role="alert">{describeError(cancelError)}</p>}
    </section>
  );
}
