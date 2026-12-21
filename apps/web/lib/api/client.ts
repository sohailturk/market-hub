/**
 * Browser API client.
 *
 * Base path `/api/v1`, sends cookies (`credentials: "include"`), parses RFC 9457
 * problem details into `ApiError`. On 401 performs one single-flight refresh,
 * retries once, then redirects to login with a `next` parameter
 * (AGENTS.md §5.3).
 */
import { ApiError, toProblem } from './errors';

const BASE = '/api/v1';
let refreshInFlight: Promise<boolean> | null = null;
let lastRefreshSucceededAt = 0;
const GRACE_MS = 5_000;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Protected calls retry once after the single-flight refresh succeeds. */
  refreshOn401?: boolean;
  idempotencyKey?: string;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

async function readJson(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('json')) return null;
  return response.json().catch(() => null);
}

function refreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  if (Date.now() - lastRefreshSucceededAt < GRACE_MS) {
    return Promise.resolve(true);
  }

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) return false;
      lastRefreshSucceededAt = Date.now();
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
  if (options.headers) Object.assign(headers, options.headers);

  let response = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (response.status === 401 && options.refreshOn401) {
    const refreshed = await refreshSession();
    if (refreshed) {
      const retryHeaders: Record<string, string> = {};
      if (options.body !== undefined) retryHeaders['Content-Type'] = 'application/json';
      if (options.idempotencyKey) retryHeaders['Idempotency-Key'] = options.idempotencyKey;
      if (options.headers) Object.assign(retryHeaders, options.headers);
      response = await fetch(`${BASE}${path}`, {
        method: options.method ?? 'GET',
        credentials: 'include',
        headers: retryHeaders,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
      });
    }
  }

  const body = await readJson(response);
  if (!response.ok) {
    throw new ApiError(response.status, toProblem(body));
  }
  return (body as T) ?? (undefined as unknown as T);
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Please try again.';
}

export function redirectToLogin(next?: string): never {
  const url = new URL('/login', window.location.origin);
  if (next) url.searchParams.set('next', next);
  window.location.replace(url.href);
  // TypeScript needs a return; this never actually returns.
  throw new Error('Redirecting to login');
}
