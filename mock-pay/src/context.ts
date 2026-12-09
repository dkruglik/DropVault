import type { MockPayConfig } from './config.js';
import type { Deps, WebhookDispatcher } from './dispatcher.js';
import type { KeyHashes } from './hooks/require-scope.js';
import type { MockPayStore } from './store.js';

/** What the route modules share; built once in `buildApp`. */
export interface Ctx {
  readonly config: MockPayConfig;
  readonly deps: Deps;
  readonly store: MockPayStore;
  readonly dispatcher: WebhookDispatcher;
  readonly keys: KeyHashes;
}
