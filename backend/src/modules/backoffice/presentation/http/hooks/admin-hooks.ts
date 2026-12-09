import { browserStateChangeHooks } from '../../../../../presentation/http/hooks/browser-state-change.js';
import { requireRole } from '../../../../../presentation/http/hooks/require-role.js';

/** Every `/api/admin/*` route: 401 without a session, 403 for a player (REQ-31), before anything else runs. */
export const adminReadHooks = [requireRole('admin')];

/** State-changing admin routes: the role check first, then Origin and CSRF (REQ-34). */
export const adminWriteHooks = [requireRole('admin'), ...browserStateChangeHooks];
