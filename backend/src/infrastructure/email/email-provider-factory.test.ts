import { describe, expect, it } from 'vitest';
import { ConfigError } from '../../config/secrets.js';
import { EmailProviderFactory } from './email-provider-factory.js';
import { MailpitEmailProvider } from './mailpit-email-provider.js';
import { MemoryEmailProvider } from './memory-email-provider.js';

const base = { appEnv: 'local', emailProvider: 'memory', mailpitApiUrl: 'http://mailpit:8025', emailFrom: 'a@b.local' } as const;

describe('EmailProviderFactory.create', () => {
  it('builds the memory and the mailpit branch locally', () => {
    expect(EmailProviderFactory.create(base)).toBeInstanceOf(MemoryEmailProvider);
    expect(EmailProviderFactory.create({ ...base, emailProvider: 'mailpit' })).toBeInstanceOf(MailpitEmailProvider);
  });

  it('refuses both in production (fail fast)', () => {
    expect(() => EmailProviderFactory.create({ ...base, appEnv: 'production' })).toThrow(ConfigError);
    expect(() => EmailProviderFactory.create({ ...base, appEnv: 'production', emailProvider: 'mailpit' })).toThrow(ConfigError);
  });
});
