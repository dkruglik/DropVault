import { LoginRequestSchema, MeResponseSchema, type SessionUser } from '@dropvault/shared';
import { ApiError, type ApiClient } from '../../../shared/lib/api-client';

export class AuthApi {
  constructor(private readonly client: ApiClient) {}

  /** The session cookie is the source of truth: `null` means nobody is signed in. */
  async me(): Promise<SessionUser | null> {
    try {
      return (await this.client.get('/api/auth/me', MeResponseSchema)).user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  }

  async login(handle: string, password: string): Promise<SessionUser> {
    const body = LoginRequestSchema.parse({ handle, password });
    return (await this.client.post('/api/auth/login', body, MeResponseSchema)).user;
  }

  logout(): Promise<void> {
    return this.client.postVoid('/api/auth/logout');
  }
}
