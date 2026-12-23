// Thin JSON client for the portal API. The session lives in an HttpOnly cookie,
// so requests only need to be same-origin.

import { shrinkImage } from './image';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;

/** Registers a callback for expired sessions (401 on an authenticated request). */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

/** Told after anything this page saved on the server, with the address; «کار من» reads its list again then. */
export const SAVED_EVENT = 'portal:saved';

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body instanceof FormData || body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'ارتباط با سرور برقرار نشد. اتصال شبکه را بررسی کنید.');
  }

  const data = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/')) onUnauthorized?.();
    // nginx answers 502-504 while the portal restarts (e.g. during an update) or is down.
    const fallback = res.status >= 502 && res.status <= 504 ? 'سرور پرتال در دسترس نیست یا در حال راه‌اندازی دوباره است. چند لحظه بعد دوباره تلاش کنید.' : 'خطای ناشناخته در سرور.';
    throw new ApiError(res.status, data?.error || fallback, data?.code);
  }
  if (method !== 'GET') window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail: url }));
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  patch: <T>(url: string, body?: unknown) => request<T>('PATCH', url, body ?? {}),
  delete: <T>(url: string, body?: unknown) => request<T>('DELETE', url, body),
};

export interface UploadedFile {
  name: string;
  url: string;
  size: number;
  mimeType: string;
}

/** Uploads one file; a part that keeps its files privately (such as «صورت‌جلسات») passes its own address. */
export async function uploadFile(file: File, endpoint = '/api/uploads') {
  const form = new FormData();
  form.append('file', await shrinkImage(file));
  return request<UploadedFile>('POST', endpoint, form);
}

export function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : 'خطای ناشناخته رخ داد.';
}
