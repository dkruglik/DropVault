export type Role = 'player' | 'admin';

/** The player behind a valid session; `sessionId` is the stored token hash. */
export interface AuthenticatedUser {
  readonly id: string;
  readonly handle: string;
  readonly displayName: string;
  readonly role: Role;
  readonly sessionId: string;
}

export interface PlayerCredentials {
  readonly id: string;
  readonly handle: string;
  readonly displayName: string;
  readonly role: Role;
  readonly passwordHash: string;
}

export interface NewSession {
  readonly tokenHash: string;
  readonly playerId: string;
  readonly expiresAt: Date;
}

export interface SessionRepository {
  findActive(tokenHash: string, now: Date): Promise<AuthenticatedUser | null>;
  /** Stores the new session and deletes the previous one (rotation) in one transaction. */
  replace(previousTokenHash: string | null, next: NewSession): Promise<void>;
  deleteOne(tokenHash: string): Promise<void>;
  deleteAllForPlayer(playerId: string): Promise<number>;
}

export interface PlayerCredentialRepository {
  findByHandle(handle: string): Promise<PlayerCredentials | null>;
}

export interface SessionPurgeRepository {
  /** Deletes at most `limit` sessions that expired at or before `now`; returns how many. */
  purgeExpiredBatch(now: Date, limit: number): Promise<number>;
}

/** Public port: resolves a session cookie value to its user, or null when absent, unknown or expired. */
export interface SessionReader {
  read(token: string | undefined): Promise<AuthenticatedUser | null>;
}
