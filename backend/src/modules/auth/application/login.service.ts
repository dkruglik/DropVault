import { randomBytes } from 'node:crypto';
import type { Clock } from '../../../shared/clock/index.js';
import type { PasswordHasher } from '../../../shared/crypto/password-hasher.js';
import { hashSessionToken, newSessionToken } from '../domain/session-token.js';
import { InvalidCredentialsError } from './errors.js';
import type { PlayerCredentialRepository, Role, SessionRepository } from './ports.js';

export interface LoginInput {
  readonly handle: string;
  readonly password: string;
  /** The session cookie the request carried, replaced on success (rotation). */
  readonly previousToken: string | undefined;
}

export interface LoginResult {
  readonly token: string;
  readonly expiresAt: Date;
  readonly user: { readonly id: string; readonly handle: string; readonly displayName: string; readonly role: Role };
}

const HOUR_MS = 3_600_000;

/** F9: verifies the password in constant shape (a dummy hash for unknown handles), then rotates the session. */
export class LoginService {
  /** Started at construction so the first unknown-handle login costs the same as any other. */
  private readonly dummyHash: Promise<string>;

  constructor(
    private readonly players: PlayerCredentialRepository,
    private readonly sessions: SessionRepository,
    private readonly hasher: Pick<PasswordHasher, 'hash' | 'verify'>,
    private readonly clock: Clock,
    private readonly sessionTtlHours: number,
  ) {
    this.dummyHash = hasher.hash(randomBytes(16).toString('hex'));
    this.dummyHash.catch(() => undefined);
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const player = await this.players.findByHandle(input.handle);
    const stored = player?.passwordHash ?? (await this.dummyHash);
    const matches = await this.hasher.verify(input.password, stored);
    if (player === null || !matches) throw new InvalidCredentialsError();
    const token = newSessionToken();
    const expiresAt = new Date(this.clock.now().getTime() + this.sessionTtlHours * HOUR_MS);
    const previous = input.previousToken === undefined || input.previousToken === '' ? null : hashSessionToken(input.previousToken);
    await this.sessions.replace(previous, { tokenHash: hashSessionToken(token), playerId: player.id, expiresAt });
    const { id, handle, displayName, role } = player;
    return { token, expiresAt, user: { id, handle, displayName, role } };
  }

}
