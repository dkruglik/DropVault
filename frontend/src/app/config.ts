/** Same-origin by default: Caddy and the Vite dev proxy both forward `/api`. Never holds secrets. */
function readBaseUrl(): string {
  const raw: unknown = import.meta.env['VITE_API_BASE_URL'];
  if (raw === undefined || raw === '') return '';
  if (typeof raw !== 'string' || !/^https?:\/\/[^\s/]+$/.test(raw)) throw new Error('VITE_API_BASE_URL must be an http(s) origin');
  return raw;
}

export const config = { apiBaseUrl: readBaseUrl() } as const;
