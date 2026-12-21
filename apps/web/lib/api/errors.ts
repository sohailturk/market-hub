/**
 * RFC 9457 Problem Details parsing.
 *
 * The API returns RFC 9457 problem details for errors. The UI shows `title`
 * or `detail`, never raw codes (AGENTS.md §5.3).
 */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  requestId?: string;
  errors?: Record<string, string[]>;
}

export interface FieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly title?: string;
  readonly detail?: string;
  readonly requestId?: string;
  readonly fieldErrors: Record<string, string[]>;

  constructor(status: number, problem: ProblemDetails | null) {
    super(
      typeof problem?.detail === 'string' && problem.detail.length > 0
        ? problem.detail
        : `Request failed with status ${status}`,
    );
    this.name = 'ApiError';
    this.status = status;
    this.title = problem?.title;
    this.detail = problem?.detail;
    this.requestId = problem?.requestId;
    this.fieldErrors = problem?.errors ?? {};
  }

  /** First field error message, if any. */
  get firstFieldError(): string | null {
    const entries = Object.entries(this.fieldErrors);
    if (entries.length === 0) return null;
    return entries[0][1]?.[0] ?? null;
  }

  /** Flattened list of field errors. */
  get allFieldErrors(): FieldError[] {
    const out: FieldError[] = [];
    for (const [field, messages] of Object.entries(this.fieldErrors)) {
      for (const message of messages ?? []) {
        out.push({ field, message });
      }
    }
    return out;
  }
}

export function toProblem(value: unknown): ProblemDetails | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as ProblemDetails;
  }
  return null;
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
