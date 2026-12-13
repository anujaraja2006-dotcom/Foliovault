import type {
  LibraryStats,
  ManagedFile,
  SidebarView,
  SortField,
  SortOrder,
  TypeFilter,
  User,
} from '../types';

// Session token kept strictly in JS memory (never written to localStorage/sessionStorage).
// Persistent sign-in across refreshes is handled by the server-issued HttpOnly cookie.
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'FolioVault',
    ...extra,
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  return headers;
}

async function parseApiResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function apiRegister(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: User; token: string }> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseApiResponse<{ user: User; token: string }>(res);
  setAuthToken(data.token);
  return data;
}

export async function apiLogin(payload: {
  email: string;
  password: string;
}): Promise<{ user: User; token: string }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseApiResponse<{ user: User; token: string }>(res);
  setAuthToken(data.token);
  return data;
}

export async function apiLogout(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(),
    });
  } finally {
    setAuthToken(null);
  }
}

export async function apiFetchMe(): Promise<User | null> {
  const res = await fetch('/api/auth/me', {
    method: 'GET',
    credentials: 'include',
    headers: buildHeaders(),
  });
  if (res.status === 401) {
    return null;
  }
  const data = await parseApiResponse<{ user: User }>(res);
  return data.user;
}

export async function apiListFiles(params: {
  view: SidebarView;
  type: TypeFilter;
  search: string;
  sortBy: SortField;
  sortOrder: SortOrder;
}): Promise<{ files: ManagedFile[]; stats: LibraryStats }> {
  const query = new URLSearchParams({
    view: params.view === 'dashboard' ? 'all' : params.view,
    type: params.type,
    search: params.search,
    sortBy: params.sortBy,
    sortOrder: params.sortOrder,
  });

  const res = await fetch(`/api/files?${query.toString()}`, {
    method: 'GET',
    credentials: 'include',
    headers: buildHeaders(),
  });
  return parseApiResponse<{ files: ManagedFile[]; stats: LibraryStats }>(res);
}

export function apiUploadFile(
  file: File,
  customName: string,
  onProgress: (percent: number) => void
): Promise<ManagedFile> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('customName', customName);
    formData.append('file', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/files/upload', true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'FolioVault');
    if (inMemoryToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${inMemoryToken}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && data.file) {
          onProgress(100);
          resolve(data.file as ManagedFile);
        } else {
          reject(new Error(data.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading file.'));
    };

    xhr.send(formData);
  });
}

export async function apiUpdateFile(
  fileId: string,
  patch: {
    customName?: string;
    isFavorite?: boolean;
    isTrashed?: boolean;
  }
): Promise<ManagedFile> {
  const res = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  const data = await parseApiResponse<{ file: ManagedFile }>(res);
  return data.file;
}

export async function apiDeleteFilePermanently(fileId: string): Promise<void> {
  const res = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildHeaders(),
  });
  await parseApiResponse<{ ok: boolean }>(res);
}

export async function apiEmptyTrash(): Promise<{ deletedCount: number }> {
  const res = await fetch('/api/files/trash/empty', {
    method: 'DELETE',
    credentials: 'include',
    headers: buildHeaders(),
  });
  return parseApiResponse<{ deletedCount: number }>(res);
}

// In-memory blob cache so thumbnails and previews stay instant without repeated downloads
const blobCache = new Map<string, Blob>();

export function clearBlobCache(): void {
  blobCache.clear();
}

export function evictBlobFromCache(fileId: string): void {
  blobCache.delete(fileId);
}

export async function apiFetchFileBlob(fileId: string): Promise<Blob> {
  const cached = blobCache.get(fileId);
  if (cached) return cached;

  const res = await fetch(`/api/files/${encodeURIComponent(fileId)}/content`, {
    method: 'GET',
    credentials: 'include',
    headers: buildHeaders(),
  });

  if (!res.ok) {
    throw new Error('Could not load file content.');
  }

  const blob = await res.blob();
  // Cap cache at 120 items to prevent excessive memory growth
  if (blobCache.size > 120) {
    const firstKey = blobCache.keys().next().value;
    if (firstKey) blobCache.delete(firstKey);
  }
  blobCache.set(fileId, blob);
  return blob;
}

export async function apiDownloadFile(file: ManagedFile): Promise<void> {
  const res = await fetch(
    `/api/files/${encodeURIComponent(file.id)}/content?download=1`,
    {
      method: 'GET',
      credentials: 'include',
      headers: buildHeaders(),
    }
  );
  if (!res.ok) {
    throw new Error('Download failed.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeBase = file.customName.replace(/[\\/:*?"<>|]/g, '_').trim() || 'file';
  const ext = `.${file.extension}`;
  link.href = url;
  link.download = safeBase.toLowerCase().endsWith(ext) ? safeBase : `${safeBase}${ext}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
