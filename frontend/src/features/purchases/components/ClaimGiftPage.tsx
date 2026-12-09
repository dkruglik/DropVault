import { GIFT_TOKEN_PATTERN } from '@dropvault/shared';
import type { Purchase } from '@dropvault/shared';
import { useRef } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { ErrorAlert } from '../../../shared/components/ErrorAlert';
import { DvButton } from '../../../shared/ds';
import { ApiError } from '../../../shared/lib/api-client';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { formatPrice } from '../../../shared/lib/format';
import { useLogout } from '../../auth/hooks/useSession';
import { useClaimGift } from '../hooks/usePurchases';
import classes from './purchases.module.css';

const CLAIM_MESSAGES: Record<string, string> = {
  ALREADY_CLAIMED: 'This gift has already been claimed.',
  EXPIRED: 'This gift link has expired. Ask the sender to send the gift again.',
  REVOKED: 'This gift was withdrawn by the sender or by support.',
};
const NOT_FOR_YOU = 'This link is not valid, or it is for another account.';

function claimMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const known = CLAIM_MESSAGES[error.code];
    if (error.status === 410 && known !== undefined) return known;
    if (error.status === 404) return NOT_FOR_YOU;
  }
  return describeError(error);
}

function isNotForYou(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

function ClaimedGift({ gift }: { gift: Purchase }) {
  return (
    <>
      <h2 tabIndex={-1} ref={(el) => el?.focus()}>
        Gift claimed
      </h2>
      <p>
        {gift.offerTitle} ({gift.gameName}) from {gift.buyerHandle}, {formatPrice(gift.amountMinor, gift.currency)}.
      </p>
      <p>
        {gift.receiptId === null ? null : <Link to={`/receipts/${encodeURIComponent(gift.receiptId)}`}>View your receipt</Link>}{' '}
        <Link to="/purchases">My purchases</Link>
      </p>
    </>
  );
}

function ClaimForm({ token, onClaimed }: { token: string; onClaimed: (gift: Purchase) => void }) {
  const claim = useClaimGift(token);
  const logout = useLogout();
  const sent = useRef(false);
  // A ref, not `isPending`: a second click can land before React re-renders with the pending state.
  const submit = () => {
    if (sent.current) return;
    sent.current = true;
    claim.mutate(undefined, { onSuccess: onClaimed, onSettled: () => (sent.current = false) });
  };
  return (
    <>
      <p>Someone sent you a gift. Claim it to add it to your purchases.</p>
      <div>
        <DvButton loading={claim.isPending} onClick={() => submit()}>
          Claim gift
        </DvButton>
      </div>
      {claim.isError ? (
        <ErrorAlert>
          {claimMessage(claim.error)} {errorReference(claim.error)}
          {isNotForYou(claim.error) ? (
            <>
              {' '}
              <DvButton variant="default" size="xs" loading={logout.isPending} onClick={() => logout.mutate()}>
                Sign out
              </DvButton>
            </>
          ) : null}
        </ErrorAlert>
      ) : null}
    </>
  );
}

/**
 * Behind `RequireRole`. The claim is a POST from this button only; opening the link never claims (D32).
 * On success the token leaves the address bar: the page is replaced by the token-free `/claimed`, which
 * shows the result from router state.
 */
export function ClaimGiftPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const shown = (useLocation().state as { gift?: Purchase } | null)?.gift;
  const claimed = (gift: Purchase) => navigate('/claimed', { replace: true, state: { gift } });
  if (shown === undefined && token === undefined) return <Navigate to="/purchases" replace />;
  if (shown === undefined && !GIFT_TOKEN_PATTERN.test(token ?? '')) return <p role="alert">This gift link is not valid.</p>;
  return (
    <section className={classes.page} aria-labelledby="claim-heading">
      <h1 id="claim-heading">Claim your gift</h1>
      <div role="status">{shown === undefined ? null : <ClaimedGift gift={shown} />}</div>
      {shown === undefined ? <ClaimForm token={token ?? ''} onClaimed={claimed} /> : null}
    </section>
  );
}
