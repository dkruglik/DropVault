/** Config failure; the message names variables only, never their values. */
export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid mock-pay configuration: ${problems.join(', ')}`);
    this.name = 'ConfigError';
  }
}
