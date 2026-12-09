import type { FastifyRequest } from 'fastify';
import { UnauthenticatedError } from '../../../../shared/errors/index.js';

/** The admin's id for audit rows; `requireRole` has already run, so a missing user is a wiring defect (401). */
export function adminId(request: FastifyRequest): string {
  if (request.user === null) throw new UnauthenticatedError();
  return request.user.id;
}
