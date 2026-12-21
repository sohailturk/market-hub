/**
 * Server API client.
 *
 * Forwards the incoming request's cookies so the API sees the user's session
 * (httpOnly cookies). Used in Server Components and route handlers
 * (AGENTS.md §5.3).
 */
import { cookies } from 'next/headers';
import { toProblem } from './errors';

const ORIGIN = process.env.NEXT_PUBLIC_API_ORIGIN ?? process.env.API_ORIGIN ?? 'http://localhost:18080';
const BASE = `${ORIGIN.replace(/\/+$/, '')}/api/v1`;

async function readJson(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('json')) return null;
  return response.json().catch(() => null);
}

export interface ServerRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
}

export async function serverApiRequest<T>(
  path: string,
  options: ServerRequestOptions = {},
): Promise<T> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore.toString();

  const headers: Record<string, string> = {};
  if (cookieHeader) headers['Cookie'] = cookieHeader;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    // Server fetch is uncached by default; ensure fresh data for sessions.
    cache: 'no-store',
    credentials: 'include',
  });

  const body = await readJson(response);
  if (!response.ok) {
    const problem = toProblem(body);
    const error = new Error(
      typeof problem?.detail === 'string' && problem.detail.length > 0
        ? problem.detail
        : `Request failed with status ${response.status}`,
    ) as Error & {
      status: number;
      title?: string;
      detail?: string;
      requestId?: string;
    };
    error.status = response.status;
    error.title = problem?.title;
    error.detail = problem?.detail;
    error.requestId = problem?.requestId;
    throw error;
  }
  return (body as T) ?? (undefined as unknown as T);
}
