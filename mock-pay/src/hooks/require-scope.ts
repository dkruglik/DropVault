import type { FastifyReply, FastifyRequest } from 'fastify';
import { SCOPES, type Scope } from '../contract.js';
import { matchesHash, sha256 } from '../signature.js';

export interface KeyHashes {
  readonly apiKeyHash: Buffer;
  readonly devKeyHash: Buffer | undefined;
}

export function hashKeys(apiKey: string, devKey: string | undefined): KeyHashes {
  return { apiKeyHash: sha256(apiKey), devKeyHash: devKey === undefined ? undefined : sha256(devKey) };
}

function scopeOf(token: string, keys: KeyHashes): Scope | undefined {
  if (matchesHash(token, keys.apiKeyHash)) return SCOPES.payments;
  if (keys.devKeyHash !== undefined && matchesHash(token, keys.devKeyHash)) return SCOPES.dev;
  return undefined;
}

/** preHandler: missing or unknown key -> 401, a key of another scope -> 403 INSUFFICIENT_SCOPE. */
export function requireScope(keys: KeyHashes, required: Scope) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const header = request.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const scope = token === '' ? undefined : scopeOf(token, keys);
    if (scope === undefined) {
      await reply.code(401).header('www-authenticate', 'Bearer').send({ error: { code: 'UNAUTHORIZED' } });
    } else if (scope !== required) {
      await reply.code(403).send({ error: { code: 'INSUFFICIENT_SCOPE' } });
    }
  };
}
