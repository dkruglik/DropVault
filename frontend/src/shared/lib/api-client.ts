import { ApiErrorSchema, CsrfResponseSchema } from '@dropvault/shared';

/** Anything with a `parse` that throws on bad input; a zod schema satisfies it. */
export interface ResponseSchema<T> {
  parse(value: unknown): T;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly errorId?: string,
    readonly fields?: readonly string[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  /** Called on a 401 from any call except the session probe and login: the session is gone. */
  onUnauthorized?: () => void;
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_PATH = '/api/auth/csrf';
/** A 401 here is a normal answer (signed out, wrong password), not an expired session. */
const SESSION_PATHS = new Set(['/api/auth/me', '/api/auth/login']);

/** The one place that talks HTTP: cookies, CSRF header on mutations, error-body mapping (rules 31, 42). */
export class ApiClient {
  private csrfToken: string | null = null;
  private csrfInFlight: Promise<string> | null = null;
  private readonly onUnauthorized: (() => void) | undefined;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? '';
    this.onUnauthorized = options.onUnauthorized;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  }

  get<T>(path: string, schema: ResponseSchema<T>): Promise<T> {
    return this.send('GET', path, undefined, schema);
  }

  post<T>(path: string, body: unknown, schema: ResponseSchema<T>): Promise<T> {
    return this.send('POST', path, body, schema);
  }

  /** For endpoints that answer 204. */
  async postVoid(path: string, body?: unknown): Promise<void> {
    await this.send('POST', path, body, null);
  }

  async delete(path: string): Promise<void> {
    await this.send('DELETE', path, undefined, null);
  }

  private async send<T>(method: string, path: string, body: unknown, schema: ResponseSchema<T> | null): Promise<T> {
    const first = await this.request(method, path, body);
    // D41: the session (and with it the CSRF subject) changes at login; refetch the token once.
    const response = MUTATING.has(method) && (await isCsrfRejection(first)) ? await this.retryWithFreshToken(method, path, body) : first;
    if (!response.ok) {
      if (response.status === 401 && !SESSION_PATHS.has(path)) this.onUnauthorized?.();
      throw await toApiError(response);
    }
    if (schema === null) return undefined as T;
    return parseBody(response, schema);
  }

  private async retryWithFreshToken(method: string, path: string, body: unknown): Promise<Response> {
    this.csrfToken = null;
    return this.request(method, path, body);
  }

  private async request(method: string, path: string, body: unknown): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (MUTATING.has(method)) headers['X-CSRF-Token'] = await this.token();
    return this.call(path, {
      method,
      headers,
      credentials: 'include',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  /** One in-flight CSRF fetch is shared by parallel mutations. */
  private token(): Promise<string> {
    if (this.csrfToken !== null) return Promise.resolve(this.csrfToken);
    this.csrfInFlight ??= this.fetchToken().finally(() => {
      this.csrfInFlight = null;
    });
    return this.csrfInFlight;
  }

  private async fetchToken(): Promise<string> {
    const response = await this.call(CSRF_PATH, { method: 'GET', credentials: 'include', headers: { Accept: 'application/json' } });
    if (!response.ok) throw await toApiError(response);
    const token = (await parseBody(response, CsrfResponseSchema)).csrfToken;
    this.csrfToken = token;
    return token;
  }

  private async call(path: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchFn(`${this.baseUrl}${path}`, init);
    } catch {
      throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection and try again.');
    }
  }
}

async function readError(response: Response): Promise<ReturnType<typeof ApiErrorSchema.safeParse>> {
  try {
    return ApiErrorSchema.safeParse(await response.clone().json());
  } catch {
    return ApiErrorSchema.safeParse(undefined);
  }
}

async function isCsrfRejection(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  const parsed = await readError(response);
  return parsed.success && parsed.data.error.code === 'CSRF_INVALID';
}

async function toApiError(response: Response): Promise<ApiError> {
  const parsed = await readError(response);
  if (!parsed.success) return new ApiError(response.status, 'INTERNAL', 'Something went wrong');
  const { code, message, errorId, fields } = parsed.data.error;
  return new ApiError(response.status, code, message, errorId, fields);
}

/** A body that is not JSON or breaks the contract is a server fault, whatever the status was. */
async function parseBody<T>(response: Response, schema: ResponseSchema<T>): Promise<T> {
  try {
    return schema.parse(await response.json());
  } catch {
    throw new ApiError(response.status, 'INTERNAL', 'Something went wrong');
  }
}
