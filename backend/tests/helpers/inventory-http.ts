import type { FastifyInstance } from 'fastify';
import { expect } from 'vitest';
import { CookieJar, fetchCsrf, loginAs, TEST_WEB_ORIGIN } from './http-session.js';
import { PASSWORD } from './inventory.js';

export interface Session {
  readonly jar: CookieJar;
  readonly csrf: string;
}

export async function logIn(app: FastifyInstance, handle: string): Promise<Session> {
  const jar = new CookieJar();
  expect((await loginAs(app, jar, handle, PASSWORD)).statusCode).toBe(200);
  return { jar, csrf: await fetchCsrf(app, jar) };
}

type Light = Awaited<ReturnType<FastifyInstance['inject']>>;

/** A state-changing request with Origin and CSRF header (unless `csrf` is overridden). */
export function send(
  app: FastifyInstance, session: Session, method: 'POST' | 'DELETE', url: string, body?: unknown,
): Promise<Light> {
  return app.inject({
    method, url,
    headers: { cookie: session.jar.header(), origin: TEST_WEB_ORIGIN, 'x-csrf-token': session.csrf },
    ...(body === undefined ? {} : { payload: body as object }),
  });
}

export function get(app: FastifyInstance, url: string, session?: Session): Promise<Light> {
  return app.inject({ method: 'GET', url, headers: session === undefined ? {} : { cookie: session.jar.header() } });
}
