export type { AuthenticatedUser, Role, SessionReader } from './application/ports.js';
export { createAuthModule, type AuthModule, type AuthModuleOptions } from './auth.module.js';
export { sessionKey as sessionRateLimitKey } from './presentation/http/hooks/session-rate-limit-key.js';
