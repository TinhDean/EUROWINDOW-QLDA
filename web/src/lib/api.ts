const TOKEN_KEY = 'ew_token';

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* bộ nhớ trình duyệt không khả dụng */
  }
}

export interface MissingCondition {
  code: string;
  message: string;
  link?: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
    public missing?: MissingCondition[],
  ) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

async function handle<T>(res: Response): Promise<T> {
  if (res.ok) {
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }
  let body: { error?: string; details?: unknown; missing?: MissingCondition[] } = {};
  try {
    body = await res.json();
  } catch {
    /* không phải JSON */
  }
  if (res.status === 401) onUnauthorized?.();
  throw new ApiError(res.status, body.error ?? `Lỗi ${res.status}`, body.details, body.missing);
}

function headers(json = true): HeadersInit {
  const h: Record<string, string> = {};
  const t = getToken();
  if (t) h.Authorization = `Bearer ${t}`;
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

export type Query = Record<string, string | number | boolean | undefined | null>;

export function qs(params?: Query): string {
  if (!params) return '';
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : '';
}

export const api = {
  get: <T>(url: string, params?: Query) => fetch(`/api${url}${qs(params)}`, { headers: headers(false) }).then((r) => handle<T>(r)),
  post: <T>(url: string, body?: unknown) =>
    fetch(`/api${url}`, { method: 'POST', headers: headers(), body: JSON.stringify(body ?? {}) }).then((r) => handle<T>(r)),
  put: <T>(url: string, body?: unknown) =>
    fetch(`/api${url}`, { method: 'PUT', headers: headers(), body: JSON.stringify(body ?? {}) }).then((r) => handle<T>(r)),
  del: <T>(url: string) => fetch(`/api${url}`, { method: 'DELETE', headers: headers(false) }).then((r) => handle<T>(r)),
  upload: <T>(url: string, form: FormData) => fetch(`/api${url}`, { method: 'POST', headers: headers(false), body: form }).then((r) => handle<T>(r)),
};

/** Tải file qua API có kiểm tra quyền (header Authorization), trả về Blob. */
export async function fetchBlob(url: string): Promise<{ blob: Blob; fileName: string }> {
  const res = await fetch(`/api${url}`, { headers: headers(false) });
  if (!res.ok) await handle(res);
  const cd = res.headers.get('Content-Disposition') ?? '';
  const m = /filename\*=UTF-8''([^;]+)/.exec(cd) ?? /filename="([^"]+)"/.exec(cd);
  return { blob: await res.blob(), fileName: m ? decodeURIComponent(m[1]) : 'download' };
}

export async function downloadFile(url: string) {
  const { blob, fileName } = await fetchBlob(url);
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
