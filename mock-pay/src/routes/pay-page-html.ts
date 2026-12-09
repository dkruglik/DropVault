import type { SessionRecord } from '../store.js';

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Static page, no scripts; each button is a plain form POST back to this origin. */
export function renderPayPage(session: SessionRecord): string {
  const amount = `${(session.amount / 100).toFixed(2)} ${escapeHtml(session.currency.toUpperCase())}`;
  const button = (action: string, label: string): string =>
    `<form method="post" action="/pay/${escapeHtml(session.id)}/${action}"><button type="submit">${label}</button></form>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>MockPay checkout</title>
<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem}
form{margin:.5rem 0}button{width:100%;padding:.75rem;font-size:1rem}</style></head>
<body><h1>MockPay</h1><p>Order ${escapeHtml(session.orderId)}: ${amount}</p>
${button('succeed', 'Succeed')}${button('fail', 'Fail')}${button('slow', 'Slow')}
</body></html>
`;
}
