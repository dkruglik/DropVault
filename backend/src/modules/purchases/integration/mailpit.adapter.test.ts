import { describe, expect, it, vi } from 'vitest';
import { EmailSendError, MailpitEmailProvider } from '../../../infrastructure/email/index.js';

/** Recorded from Mailpit v1.2x: `POST /api/v1/send` answers 200 with the stored message id. */
const RECORDED_OK = JSON.stringify({ ID: 'Gp9o2w3fQ5xJ7n4kXwY8tV' });
const message = { to: 'player2@dropvault.local', subject: 'A gift', text: 'Claim it: http://localhost:5173/claim/abc' };

interface Call { url: string; init: RequestInit }

function adapter(respond: () => Promise<Response>, calls: Call[] = []): MailpitEmailProvider {
  const fetchFn: typeof fetch = (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Promise((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      respond().then(resolve, reject);
    });
  };
  return new MailpitEmailProvider({ apiUrl: 'http://mailpit:8025', from: 'drops@dropvault.local', fetchFn, timeoutMs: 50 });
}

describe('MailpitEmailProvider (D20)', () => {
  it('POSTs the JSON send API with plain fetch and accepts the recorded reply', async () => {
    const calls: Call[] = [];
    await adapter(() => Promise.resolve(new Response(RECORDED_OK, { status: 200 })), calls).send(message);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://mailpit:8025/api/v1/send');
    expect(calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      From: { Email: 'drops@dropvault.local' }, To: [{ Email: 'player2@dropvault.local' }], Subject: 'A gift', Text: message.text,
    });
  });

  it.each([
    ['an HTTP error', () => Promise.resolve(new Response('boom with player2@dropvault.local', { status: 500 })), 'HTTP_500'],
    ['an invalid reply', () => Promise.resolve(new Response('{"nope":1}', { status: 200 })), 'INVALID_REPLY'],
    ['a network failure', () => Promise.reject(new TypeError('connect ECONNREFUSED')), 'NETWORK'],
    ['a timeout', () => new Promise<Response>(() => undefined), 'TIMEOUT'],
  ])('throws an EmailSendError with only a code on %s', async (_name, respond, code) => {
    const failure = await adapter(respond).send(message).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(EmailSendError);
    expect((failure as EmailSendError).code).toBe(code);
    expect((failure as EmailSendError).message).not.toContain('player2');
  });
});

describe('MailpitEmailProvider, error replies', () => {
  it('cancels the body of a non-2xx reply before throwing, so the connection is freed', async () => {
    const body = new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(new TextEncoder().encode('oops')) });
    const cancel = vi.spyOn(body, 'cancel');
    const provider = adapter(() => Promise.resolve(new Response(body, { status: 503 })));
    await expect(provider.send(message)).rejects.toMatchObject({ code: 'HTTP_503' });
    expect(cancel).toHaveBeenCalled();
  });
});
