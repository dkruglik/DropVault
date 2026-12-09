import { ConfigError } from '../../config/secrets.js';
import type { EmailProvider } from './email-provider.js';
import { MailpitEmailProvider } from './mailpit-email-provider.js';
import { MemoryEmailProvider } from './memory-email-provider.js';

export interface EmailProviderConfig {
  readonly appEnv: 'local' | 'production';
  readonly emailProvider: 'mailpit' | 'memory';
  readonly mailpitApiUrl: string;
  readonly emailFrom: string;
  readonly fetchFn?: typeof fetch;
}

/**
 * Rule 44's factory with the branches this project needs (exception in the plan, section 2.2):
 * `memory` for tests and `mailpit` for local. Production refuses both, because no real provider exists.
 */
export class EmailProviderFactory {
  static create(config: EmailProviderConfig): EmailProvider {
    if (config.appEnv === 'production') {
      throw new ConfigError([`EMAIL_PROVIDER: ${config.emailProvider} is refused when APP_ENV=production`]);
    }
    if (config.emailProvider === 'memory') return new MemoryEmailProvider();
    return new MailpitEmailProvider({
      apiUrl: config.mailpitApiUrl,
      from: config.emailFrom,
      ...(config.fetchFn === undefined ? {} : { fetchFn: config.fetchFn }),
    });
  }
}
