export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly line?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function request(path: string, init: RequestInit & { method: 'DELETE' }): Promise<void>;
export function request<T>(path: string, init?: RequestInit, acceptedStatuses?: number[]): Promise<T>;
export async function request<T>(
  path: string,
  init: RequestInit = {},
  acceptedStatuses: number[] = [],
): Promise<T | void> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      cache: 'no-store',
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Сервер недоступен. Проверьте соединение и попробуйте ещё раз.',
    );
  }
  if (init.method === 'DELETE' && response.status === 204) return;
  const body = await response.json().catch(() => null);
  if (!response.ok && !acceptedStatuses.includes(response.status)) {
    throw new ApiError(
      response.status,
      body?.code ?? 'REQUEST_FAILED',
      body?.message ?? 'Не удалось выполнить запрос.',
      body?.line,
    );
  }
  if (body === null)
    throw new ApiError(response.status, 'INVALID_RESPONSE', 'Сервер вернул неожиданный ответ.');
  return body as T;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Произошла ошибка. Попробуйте ещё раз.';
}
