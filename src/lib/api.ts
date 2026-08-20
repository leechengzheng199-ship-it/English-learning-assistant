export class ApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code = 'http_error', status = 500) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    throw new ApiError(
      json?.error?.message || `HTTP ${res.status}`,
      json?.error?.code || 'http_error',
      res.status,
    );
  }
  return json.data as T;
}

export type User = {
  id: string;
  email: string;
  displayName?: string;
};

export type AuthSession = {
  user: User | null;
};
