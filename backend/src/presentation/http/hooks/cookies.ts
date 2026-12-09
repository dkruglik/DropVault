import { randomUUID } from 'node:crypto';
import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyReply, FastifyRequest } from 'fastify';
import './security-types.js';

export const SESSION_COOKIE = 'dv_session';
export const ANON_COOKIE = 'dv_anon';
export const ANON_TTL_SECONDS = 30 * 60;

export function baseCookieOptions(secure: boolean): CookieSerializeOptions {
  return { path: '/', httpOnly: true, sameSite: 'lax', secure };
}

/** The identity a CSRF token is bound to: the session cookie, else the signed anonymous id (D41). */
export function csrfSubjectOf(request: FastifyRequest): string | undefined {
  const session = request.cookies[SESSION_COOKIE];
  if (session !== undefined && session !== '') return `session:${session}`;
  const anon = request.cookies[ANON_COOKIE];
  if (anon === undefined) return undefined;
  const unsigned = request.unsignCookie(anon);
  if (!unsigned.valid || unsigned.value === null) return undefined;
  const issuedAt = Number(unsigned.value.slice(unsigned.value.lastIndexOf('.') + 1));
  const age = request.server.security.clock.now().getTime() - issuedAt;
  // The signed issue time enforces the 30-minute lifetime on the server, not only in the browser.
  return Number.isFinite(age) && age >= 0 && age < ANON_TTL_SECONDS * 1000 ? `anon:${unsigned.value}` : undefined;
}

/** Starts a 30-minute anonymous identity for a visitor with no session (signed `dv_anon`). */
export function issueAnonymousSubject(request: FastifyRequest, reply: FastifyReply): string {
  const id = `${randomUUID()}.${request.server.security.clock.now().getTime()}`;
  void reply.setCookie(ANON_COOKIE, id, {
    ...baseCookieOptions(request.server.security.secureCookies),
    signed: true,
    maxAge: ANON_TTL_SECONDS,
  });
  return `anon:${id}`;
}
