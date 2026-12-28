import { AuthContext } from './integration.types';
import {
  AuthRequiredError, PermanentIntegrationError, RateLimitError, TransientIntegrationError,
} from './errors';

const DEFAULT_TIMEOUT_MS = 30_000;

export interface AuthorizedRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined>;
  /** JSON body. */
  json?: unknown;
  /** Raw body (for multipart uploads). Takes precedence over `json`. */
  body?: string | Buffer;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

/**
 * Bearer-authenticated JSON request shared by every OAuth app. Maps HTTP failures to
 * engine error classes and retries once with a fresh token on 401.
 */
export async function authorizedRequest<T>(auth: AuthContext, url: string, request: AuthorizedRequest = {}): Promise<T> {
  const target = new URL(url);
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value !== undefined && value !== '') target.searchParams.set(key, String(value));
  }

  const method = request.method ?? 'GET';
  const readOnly = method === 'GET';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await auth.getAccessToken({ forceRefresh: attempt > 0 });
    let response: Response;
    try {
      response = await fetch(target, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(request.json !== undefined && request.body === undefined ? { 'Content-Type': 'application/json' } : {}),
          ...request.headers,
        },
        body: typeof request.body === 'string' ? request.body
          : request.body ? new Uint8Array(request.body)
            : request.json !== undefined ? JSON.stringify(request.json) : undefined,
        signal: AbortSignal.timeout(request.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
    } catch {
      // Network/timeout failures on read-only requests cannot cause side effects;
      // mutating requests remain ambiguous (`executionCertainty` unset).
      throw new TransientIntegrationError(`Could not reach ${target.host}`, undefined, readOnly ? 'pre_dispatch' : undefined);
    }

    if (response.status === 401 && attempt === 0) continue;
    if (response.ok) {
      if (response.status === 204) return undefined as T;
      const text = await response.text();
      return (text ? JSON.parse(text) : {}) as T;
    }
    throw await toIntegrationError(response, target.host, readOnly);
  }
  throw new AuthRequiredError('The connected account is no longer authorized. Reconnect it.', undefined, 'pre_dispatch');
}

async function toIntegrationError(response: Response, host: string, readOnly: boolean) {
  const { message, reasons } = await providerErrorInfo(response);
  const text = `${host} responded ${response.status}${message ? `: ${message}` : ''}`;
  // Auth/scope rejections, rate limits, and 4xx rejections did not execute the action.
  if (response.status === 401) return new AuthRequiredError(text, undefined, 'pre_dispatch');
  if (
    response.status === 403
    && (reasons.some((reason) => /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(reason))
      || /insufficient\s+(permission|authentication\s+scopes)/i.test(message))
  ) {
    return new AuthRequiredError(text, undefined, 'pre_dispatch');
  }
  if (
    response.status === 429
    || (response.status === 403 && /rate|quota|userRateLimitExceeded|rateLimitExceeded/i.test(`${message} ${reasons.join(' ')}`))
  ) {
    const retryAfter = Number(response.headers.get('retry-after'));
    return new RateLimitError(text, Number.isFinite(retryAfter) ? retryAfter * 1000 : undefined, 'pre_dispatch');
  }
  // 5xx/408 on mutating requests stay ambiguous; read-only GETs are safe to retry.
  if (response.status >= 500 || response.status === 408) {
    return new TransientIntegrationError(text, undefined, readOnly ? 'pre_dispatch' : undefined);
  }
  return new PermanentIntegrationError(text, undefined, 'pre_dispatch');
}

interface GoogleErrorBody {
  error?: {
    message?: string;
    errors?: { reason?: string }[];
    details?: { reason?: string }[];
  } | string;
  error_description?: string;
  message?: string;
}

async function providerErrorInfo(response: Response): Promise<{ message: string; reasons: string[] }> {
  try {
    const body = (await response.json()) as GoogleErrorBody;
    const message = typeof body.error === 'object' ? body.error?.message : body.error_description ?? body.message ?? body.error;
    const reasons = typeof body.error === 'object'
      ? [
        ...(body.error?.errors ?? []).map((item) => item.reason ?? ''),
        ...(body.error?.details ?? []).map((item) => item.reason ?? ''),
      ].filter(Boolean)
      : [];
    return { message: typeof message === 'string' ? message.slice(0, 500) : '', reasons };
  } catch {
    return { message: '', reasons: [] };
  }
}
