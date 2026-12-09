/** D10, REQ-8: live counters refresh every 2 s while the tab is visible. */
export const STOCK_POLL_MS = 2000;

/** Query key prefix of the catalog list; the offer page reads its first paint from it. */
export const OFFERS_KEY = 'offers';

/** REQ-20: the checkout result page re-reads the order every 2 s until the webhook settles it. */
export const ORDER_POLL_MS = 2000;
