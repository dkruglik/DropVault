import { describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../../shared/clock/index.js';
import { hashSessionToken } from '../domain/session-token.js';
import { InvalidCredentialsError } from './errors.js';
import { LoginService } from './login.service.js';
import type { PlayerCredentials, SessionRepository } from './ports.js';

const PLAYER: PlayerCredentials = { id: 'p1', handle: 'ann', displayName: 'Ann', role: 'player', passwordHash: 'stored' };
const clock = new FakeClock(new Date('2026-12-09T12:00:00Z'));

function setup(player: PlayerCredentials | null, matches: boolean): {
  service: LoginService;
  replace: ReturnType<typeof vi.fn>;
  verify: ReturnType<typeof vi.fn>;
} {
  const replace = vi.fn<SessionRepository['replace']>(() => Promise.resolve());
  const verify = vi.fn(() => Promise.resolve(matches));
  const sessions = { replace } as unknown as SessionRepository;
  const hasher = { verify, hash: vi.fn(() => Promise.resolve('dummy')) };
  const service = new LoginService({ findByHandle: () => Promise.resolve(player) }, sessions, hasher, clock, 12);
  return { service, replace, verify };
}

describe('LoginService', () => {
  it('computes the dummy hash at construction, not on the first unknown login', () => {
    const hash = vi.fn(() => Promise.resolve('dummy'));
    const sessions = {} as unknown as SessionRepository;
    new LoginService({ findByHandle: () => Promise.resolve(null) }, sessions, { hash, verify: vi.fn() }, clock, 12);
    expect(hash).toHaveBeenCalledTimes(1);
  });

  it('stores only the token hash, expires after the TTL and rotates the previous session', async () => {
    const { service, replace } = setup(PLAYER, true);
    const result = await service.login({ handle: 'ann', password: 'pw', previousToken: 'old-token' });
    expect(replace).toHaveBeenCalledWith(hashSessionToken('old-token'), {
      tokenHash: hashSessionToken(result.token), playerId: 'p1', expiresAt: new Date('2026-12-10T00:00:00Z'),
    });
    expect(result.user).toEqual({ id: 'p1', handle: 'ann', displayName: 'Ann', role: 'player' });
  });

  it('verifies against a dummy hash for an unknown handle and creates no session', async () => {
    const { service, replace, verify } = setup(null, false);
    await expect(service.login({ handle: 'nobody', password: 'pw', previousToken: undefined })).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(verify).toHaveBeenCalledWith('pw', 'dummy');
    expect(replace).not.toHaveBeenCalled();
  });

  it('fails the same way for a wrong password', async () => {
    const { service, replace } = setup(PLAYER, false);
    await expect(service.login({ handle: 'ann', password: 'bad', previousToken: undefined })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', statusCode: 401 });
    expect(replace).not.toHaveBeenCalled();
  });
});
