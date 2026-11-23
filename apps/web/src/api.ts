import type { ApiError } from '@hsmart/contracts';

export class RequestError extends Error {
  constructor(
    public status: number,
    public details: ApiError,
  ) {
    super(details.message);
  }
}
/** User-facing text for a failed request, including field-level validation details. */
export function describeError(error: unknown): string {
  const err = error as Partial<RequestError>;
  const fields = [...new Set(Object.values(err.details?.fields || {}).filter(Boolean))];
  const message = err.message || 'No se pudo completar la operación.';
  return fields.length ? `${message} ${fields.join(' ')}` : message;
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...options.headers },
      signal: options.signal || AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new RequestError(0, {
      message: 'No se pudo conectar con el servidor. Revisa tu conexión y vuelve a intentar.',
    });
  }
  const data = await response.json().catch(() => ({
    message: 'El servidor no devolvió una respuesta válida. Inténtalo nuevamente.',
  }));
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login' && path !== '/auth/me')
      window.dispatchEvent(new Event('session-expired'));
    throw new RequestError(response.status, data);
  }
  return data;
}
export function post<T>(path: string, body: unknown, key: string) {
  return api<T>(path, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Idempotency-Key': key },
  });
}
export function put<T>(path: string, body: unknown, key: string = crypto.randomUUID()) {
  return api<T>(path, {
    method: 'PUT',
    body: JSON.stringify(body),
    headers: { 'Idempotency-Key': key },
  });
}
