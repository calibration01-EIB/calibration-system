const allowedBuckets = new Set([
  'certificates',
  'repair-docs',
  'standard-weight-certs',
  'calibration-work-batches',
]);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-app-token, x-cal-storage-action, x-cal-storage-bucket, x-cal-storage-path, x-cal-storage-upsert, x-cal-storage-expires',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

type JsonRecord = Record<string, unknown>;
type StorageRow = {
  bucket_id: string;
  object_path: string;
  drive_file_id: string;
  mime_type: string;
  size_bytes: number;
  sha256: string | null;
  verification_status: 'pending' | 'verified' | 'error';
  is_deleted: boolean;
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

function requiredEnv(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new HttpError(503, `Server configuration is missing: ${name}`);
  return value;
}

function serviceKey() {
  const direct = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
  if (direct) return direct;
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (raw) {
    try {
      const keys = JSON.parse(raw) as Record<string, string>;
      if (keys.default) return keys.default;
    } catch (_) {}
  }
  throw new HttpError(503, 'Server configuration is missing the Supabase service key');
}

function encodePath(value: string) {
  return value.split('/').map((part) => encodeURIComponent(part)).join('/');
}

function validateLogicalPath(value: string) {
  if (!value || value.length > 1024 || value.startsWith('/') || value.includes('\\')
      || value.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new HttpError(400, 'Invalid object path');
  }
  return value;
}

function validateBucket(value: string) {
  if (!allowedBuckets.has(value)) throw new HttpError(400, 'Unsupported storage bucket');
  return value;
}

function supabaseHeaders(token: string, extra: Record<string, string> = {}) {
  const key = serviceKey();
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'x-app-token': token,
    ...extra,
  };
}

async function sbRequest(path: string, token: string, init: RequestInit = {}) {
  const response = await fetch(`${requiredEnv('SUPABASE_URL')}${path}`, {
    ...init,
    headers: { ...supabaseHeaders(token), ...(init.headers as Record<string, string> || {}) },
  });
  const text = await response.text();
  let payload: unknown = text;
  try { payload = text ? JSON.parse(text) : null; } catch (_) {}
  if (!response.ok) {
    const message = typeof payload === 'object' && payload && 'message' in payload
      ? String((payload as JsonRecord).message) : 'Supabase request failed';
    throw new HttpError(response.status >= 500 ? 502 : response.status, message);
  }
  return payload;
}

async function validateSession(token: string, write: boolean) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
    throw new HttpError(401, 'Please sign in again');
  }
  const result = await sbRequest('/rest/v1/rpc/app_current_role', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const role = typeof result === 'string' ? result : '';
  if (!role) throw new HttpError(401, 'Your session has expired');
  if (write && role !== 'admin' && role !== 'editor') {
    throw new HttpError(403, 'This account cannot change files');
  }
  return role;
}

async function mapping(bucket: string, path: string, token: string): Promise<StorageRow | null> {
  const query = new URLSearchParams({
    select: 'bucket_id,object_path,drive_file_id,mime_type,size_bytes,sha256,verification_status,is_deleted',
    bucket_id: `eq.${bucket}`,
    object_path: `eq.${path}`,
    limit: '1',
  });
  const rows = await sbRequest(`/rest/v1/google_drive_objects?${query}`, token) as StorageRow[];
  return rows?.[0] || null;
}

async function upsertMapping(row: Partial<StorageRow> & { bucket_id: string; object_path: string }, token: string) {
  const query = new URLSearchParams({ on_conflict: 'bucket_id,object_path' });
  await sbRequest(`/rest/v1/google_drive_objects?${query}`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(row),
  });
}

async function markDeleted(bucket: string, path: string, token: string) {
  const query = new URLSearchParams({ bucket_id: `eq.${bucket}`, object_path: `eq.${path}` });
  await sbRequest(`/rest/v1/google_drive_objects?${query}`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ is_deleted: true, updated_at: new Date().toISOString() }),
  });
}

let cachedRootFolderId = '';
const cachedInstrumentFolderIds = new Map<string, string>();

async function driveRootFolderId(token: string, driveToken: string) {
  if (cachedRootFolderId) return cachedRootFolderId;
  const query = new URLSearchParams({ select: 'setting_value', setting_key: 'eq.root_folder_id', limit: '1' });
  const rows = await sbRequest(`/rest/v1/google_drive_settings?${query}`, token) as Array<{ setting_value: string }>;
  if (rows?.[0]?.setting_value) {
    cachedRootFolderId = rows[0].setting_value;
    return cachedRootFolderId;
  }
  const findQuery = new URLSearchParams({
    q: "trashed = false and appProperties has { key='calibration_storage_root' and value='v1' }",
    fields: 'files(id,name,mimeType)',
    pageSize: '1',
  });
  const findResponse = await driveRequest(`https://www.googleapis.com/drive/v3/files?${findQuery}`, driveToken);
  const found = await findResponse.json() as { files?: JsonRecord[] };
  let folder = found.files?.[0] || null;
  if (!folder) {
    const created = await driveRequest('https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType', driveToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Calibration System Files',
        mimeType: 'application/vnd.google-apps.folder',
        parents: ['root'],
        appProperties: { calibration_storage_root: 'v1' },
      }),
    });
    folder = await created.json() as JsonRecord;
  }
  if (typeof folder.id !== 'string') throw new HttpError(502, 'Google Drive did not confirm the application folder');
  const insertQuery = new URLSearchParams({ on_conflict: 'setting_key' });
  await sbRequest(`/rest/v1/google_drive_settings?${insertQuery}`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ setting_key: 'root_folder_id', setting_value: folder.id }),
  });
  const finalRows = await sbRequest(`/rest/v1/google_drive_settings?${query}`, token) as Array<{ setting_value: string }>;
  cachedRootFolderId = finalRows?.[0]?.setting_value || folder.id;
  return cachedRootFolderId;
}

let cachedAccessToken = '';
let cachedAccessTokenExpiry = 0;

async function driveAccessToken() {
  if (cachedAccessToken && Date.now() < cachedAccessTokenExpiry - 60_000) return cachedAccessToken;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: requiredEnv('GOOGLE_DRIVE_CLIENT_ID'),
      client_secret: requiredEnv('GOOGLE_DRIVE_CLIENT_SECRET'),
      refresh_token: requiredEnv('GOOGLE_DRIVE_REFRESH_TOKEN'),
      grant_type: 'refresh_token',
    }),
  });
  const payload = await response.json().catch(() => ({})) as JsonRecord;
  if (!response.ok || typeof payload.access_token !== 'string') {
    cachedAccessToken = '';
    throw new HttpError(502, 'Google Drive authorization failed; check the configured OAuth secrets');
  }
  cachedAccessToken = payload.access_token;
  cachedAccessTokenExpiry = Date.now() + Number(payload.expires_in || 3600) * 1000;
  return cachedAccessToken;
}

async function driveRequest(url: string, token: string, init: RequestInit = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers as Record<string, string> || {}) },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as JsonRecord;
    const message = typeof payload.error === 'object' && payload.error && 'message' in payload.error
      ? String((payload.error as JsonRecord).message) : 'Google Drive request failed';
    throw new HttpError(response.status === 404 ? 404 : response.status >= 500 ? 502 : 400, message);
  }
  return response;
}

function instrumentCodeFromPath(bucket: string, path: string) {
  if (bucket !== 'certificates') return null;
  const folder = path.split('/')[0] || '';
  if (!folder.startsWith('cert_') && !folder.startsWith('photos_')) return null;
  const first = folder.indexOf('_');
  const second = folder.indexOf('_', first + 1);
  if (second < 0) return null;
  const code = folder.slice(second + 1).trim();
  return code || null;
}

async function driveInstrumentFolderId(code: string, token: string, driveToken: string, rootId: string) {
  const folderName = code.replace(/[\\/\u0000-\u001f]/g, '_').trim().slice(0, 180) || 'Unknown ID Code';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code.trim().toLocaleLowerCase()));
  const fingerprint = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const cacheKey = `${rootId}:${fingerprint}`;
  const cached = cachedInstrumentFolderIds.get(cacheKey);
  if (cached) return cached;

  const findQuery = new URLSearchParams({
    q: `trashed = false and '${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='cal_instrument_folder' and value='${fingerprint}' }`,
    fields: 'files(id,name)',
    pageSize: '1',
    spaces: 'drive',
  });
  const findResponse = await driveRequest(`https://www.googleapis.com/drive/v3/files?${findQuery}`, driveToken);
  const found = await findResponse.json() as { files?: Array<JsonRecord> };
  let folder = found.files?.[0] || null;
  if (!folder) {
    const created = await driveRequest('https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType', driveToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [rootId],
        appProperties: { cal_instrument_folder: fingerprint },
      }),
    });
    folder = await created.json() as JsonRecord;
  }
  if (typeof folder.id !== 'string') throw new HttpError(502, 'Google Drive did not confirm the instrument folder');
  cachedInstrumentFolderIds.set(cacheKey, folder.id);
  return folder.id;
}

async function moveDriveFileToFolder(fileId: string, folderId: string, token: string) {
  const query = new URLSearchParams({ fields: 'id,parents' });
  const response = await driveRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${query}`, token);
  const file = await response.json() as { parents?: string[] };
  const parents = file.parents || [];
  if (parents.includes(folderId)) return;
  const updateQuery = new URLSearchParams({ addParents: folderId, fields: 'id,parents' });
  if (parents.length) updateQuery.set('removeParents', parents.join(','));
  await driveRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${updateQuery}`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
}

async function findDriveFile(storageKey: string, token: string) {
  const query = new URLSearchParams({
    q: `trashed = false and appProperties has { key='cal_storage_key' and value='${storageKey}' }`,
    fields: 'files(id,name,mimeType,size,md5Checksum,appProperties)',
    pageSize: '10',
    spaces: 'drive',
  });
  const response = await driveRequest(`https://www.googleapis.com/drive/v3/files?${query}`, token);
  const result = await response.json() as { files?: Array<JsonRecord> };
  return result.files?.[0] || null;
}

async function beginDriveUpload(
  fileId: string | null,
  metadata: JsonRecord,
  mimeType: string,
  size: number,
  token: string,
) {
  const method = fileId ? 'PATCH' : 'POST';
  const endpoint = fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=resumable&fields=id,name,mimeType,size,md5Checksum`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,md5Checksum';
  const response = await driveRequest(endpoint, token, {
    method,
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify(metadata),
  });
  const location = response.headers.get('Location');
  if (!location) throw new HttpError(502, 'Google Drive did not return an upload session');
  return location;
}

async function uploadObject(req: Request, bucket: string, path: string, token: string) {
  const size = Number(req.headers.get('content-length'));
  if (!Number.isSafeInteger(size) || size < 0 || size > 52_428_800) {
    throw new HttpError(413, 'File must be 50 MiB or smaller');
  }
  const mimeType = (req.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
  const upsert = req.headers.get('x-cal-storage-upsert') === 'true';
  const old = await mapping(bucket, path, token);
  if (old && !old.is_deleted && !upsert) throw new HttpError(409, 'Object already exists');

  const driveToken = await driveAccessToken();
  const keyDigest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${bucket}|${path}`));
  const storageKey = Array.from(new Uint8Array(keyDigest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  let fileId = old && !old.is_deleted ? old.drive_file_id : null;
  if (!fileId) {
    const existingDriveFile = await findDriveFile(storageKey, driveToken);
    fileId = existingDriveFile && typeof existingDriveFile.id === 'string' ? existingDriveFile.id : null;
  }

  const rootId = await driveRootFolderId(token, driveToken);
  const instrumentCode = instrumentCodeFromPath(bucket, path);
  const parentId = instrumentCode
    ? await driveInstrumentFolderId(instrumentCode, token, driveToken, rootId)
    : rootId;
  const name = path.split('/').at(-1) || 'file';
  const metadata = {
    name,
    ...(fileId ? {} : { parents: [parentId] }),
    appProperties: { cal_storage_key: storageKey, cal_bucket: bucket },
  };
  const sessionUrl = await beginDriveUpload(fileId, metadata, mimeType, size, driveToken);
  const body = req.body || new Uint8Array();
  const response = await fetch(sessionUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType, 'Content-Length': String(size) },
    body,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as JsonRecord;
    const message = typeof payload.error === 'object' && payload.error && 'message' in payload.error
      ? String((payload.error as JsonRecord).message) : 'File upload failed';
    throw new HttpError(response.status >= 500 ? 502 : response.status, message);
  }
  const uploaded = await response.json() as JsonRecord;
  if (typeof uploaded.id !== 'string') throw new HttpError(502, 'Google Drive did not confirm the uploaded file');
  if (instrumentCode) await moveDriveFileToFolder(uploaded.id, parentId, driveToken);
  const row: Partial<StorageRow> & { bucket_id: string; object_path: string } = {
    bucket_id: bucket,
    object_path: path,
    drive_file_id: uploaded.id,
    mime_type: typeof uploaded.mimeType === 'string' ? uploaded.mimeType : mimeType,
    size_bytes: Number(uploaded.size || size),
    sha256: null,
    verification_status: 'pending',
    is_deleted: false,
    updated_at: new Date().toISOString(),
  };
  await upsertMapping(row, token);
  return {
    data: { path, id: uploaded.id, fullPath: path },
    error: null,
  };
}

async function listObjects(bucket: string, prefix: string, token: string, requestUrl: URL) {
  const rows: StorageRow[] = [];
  const pageSize = 1000;
  for (let offset = 0; offset < 100_000; offset += pageSize) {
    const query = new URLSearchParams({
      select: 'bucket_id,object_path,drive_file_id,mime_type,size_bytes,sha256,verification_status,is_deleted',
      bucket_id: `eq.${bucket}`,
      order: 'object_path.asc',
      limit: String(pageSize),
      offset: String(offset),
    });
    const page = await sbRequest(`/rest/v1/google_drive_objects?${query}`, token) as StorageRow[];
    rows.push(...(page || []));
    if (!page || page.length < pageSize) break;
  }
  const active = rows.filter((row) => !row.is_deleted && row.object_path.startsWith(prefix));
  const instrumentCode = instrumentCodeFromPath(bucket, prefix);
  if (instrumentCode && active.length) {
    try {
      const driveToken = await driveAccessToken();
      const rootId = await driveRootFolderId(token, driveToken);
      const folderId = await driveInstrumentFolderId(instrumentCode, token, driveToken, rootId);
      for (const row of active) await moveDriveFileToFolder(row.drive_file_id, folderId, driveToken);
    } catch (error) {
      // Keep listing available even if Drive cannot organize the existing files yet.
      console.warn('Could not organize instrument files in Drive', error);
    }
  }
  const children = new Map<string, JsonRecord>();
  for (const row of active) {
    const rest = row.object_path.slice(prefix.length);
    if (!rest) continue;
    const slash = rest.indexOf('/');
    if (slash >= 0) {
      const name = rest.slice(0, slash);
      children.set(name, { name, id: null, metadata: null });
      continue;
    }
    children.set(rest, {
      name: rest,
      id: row.drive_file_id,
      created_at: null,
      updated_at: null,
      metadata: { size: row.size_bytes, mimetype: row.mime_type, cacheControl: '' },
    });
  }
  let data = [...children.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const search = requestUrl.searchParams.get('search')?.toLocaleLowerCase();
  if (search) data = data.filter((item) => String(item.name).toLocaleLowerCase().includes(search));
  const offset = Math.max(0, Number(requestUrl.searchParams.get('offset') || 0));
  const limit = Math.min(1000, Math.max(1, Number(requestUrl.searchParams.get('limit') || 100)));
  return { data: data.slice(offset, offset + limit), error: null };
}

async function deleteSupabaseSource(bucket: string, path: string, token: string) {
  const key = serviceKey();
  const response = await fetch(`${requiredEnv('SUPABASE_URL')}/storage/v1/object/${encodeURIComponent(bucket)}/${encodePath(path)}`, {
    method: 'DELETE',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'x-app-token': token },
  });
  if (response.status === 404) return;
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as JsonRecord;
    const code = String(payload.error || payload.code || '').toLowerCase();
    const message = String(payload.message || '').toLowerCase();
    // Storage returns HTTP 400 for missing objects even though its internal
    // status is 404 (NoSuchKey). In that case there is no Supabase copy to clean up.
    if (code === 'not_found' || code === 'nosuchkey' || message === 'object not found') return;
    throw new HttpError(response.status >= 500 ? 502 : response.status, 'Supabase cleanup could not be confirmed');
  }
}

async function removeObjects(bucket: string, paths: string[], token: string) {
  if (!Array.isArray(paths) || paths.length > 100) throw new HttpError(400, 'Invalid object list');
  const role = await validateSession(token, true);
  const driveToken = await driveAccessToken();
  const removed: string[] = [];
  for (const rawPath of paths) {
    const path = validateLogicalPath(rawPath);
    const row = await mapping(bucket, path, token);
    if (!row || row.is_deleted) continue;
    if (bucket === 'calibration-work-batches') {
      const allowed = await sbRequest('/rest/v1/rpc/cw_claimed_orphan_delete_allowed', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_token: token, p_bucket_id: bucket, p_storage_path: path }),
      });
      if (allowed !== true) throw new HttpError(403, 'The calibration document cleanup claim is missing or no longer valid');
    } else if (role !== 'admin' && role !== 'editor') {
      throw new HttpError(403, 'This account cannot remove files');
    }
    // App-initiated deletes mirror the selected storage backend. Calibration-work
    // additionally needs the source absent for its existing cleanup confirmation RPC.
    await deleteSupabaseSource(bucket, path, token);
    try {
      await driveRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(row.drive_file_id)}`, driveToken, { method: 'DELETE' });
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 404) throw error;
    }
    await markDeleted(bucket, path, token);
    removed.push(path);
  }
  return { data: removed.map((path) => ({ name: path.split('/').at(-1), bucket_id: bucket })), error: null };
}

function base64url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function signDownload(bucket: string, path: string, expires: number) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(requiredEnv('GOOGLE_DRIVE_SIGNING_SECRET')),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const value = `${bucket}\n${path}\n${expires}`;
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return base64url(new Uint8Array(signature));
}

async function verifyDownload(bucket: string, path: string, expires: number, supplied: string) {
  if (!Number.isSafeInteger(expires) || expires < Math.floor(Date.now() / 1000)
      || expires > Math.floor(Date.now() / 1000) + 3600) return false;
  const expected = await signDownload(bucket, path, expires);
  const left = new TextEncoder().encode(expected);
  const right = new TextEncoder().encode(supplied);
  if (left.length !== right.length) return false;
  return left.reduce((difference, byte, index) => difference | (byte ^ right[index]), 0) === 0;
}

async function createSignedUrl(bucket: string, path: string, expiresIn: number, token: string) {
  const row = await mapping(bucket, path, token);
  if (!row) throw new HttpError(404, 'File not found');
  if (row.is_deleted) throw new HttpError(410, 'File was deleted');
  const seconds = Math.min(3600, Math.max(30, Number(expiresIn) || 300));
  const expires = Math.floor(Date.now() / 1000) + seconds;
  const signature = await signDownload(bucket, path, expires);
  const url = new URL('/functions/v1/google-drive-storage', requiredEnv('SUPABASE_URL'));
  url.searchParams.set('action', 'download');
  url.searchParams.set('bucket', bucket);
  url.searchParams.set('path', path);
  url.searchParams.set('expires', String(expires));
  url.searchParams.set('sig', signature);
  return { data: { signedUrl: url.href, path }, error: null };
}

async function downloadObject(url: URL) {
  const bucket = validateBucket(url.searchParams.get('bucket') || '');
  const path = validateLogicalPath(url.searchParams.get('path') || '');
  const expires = Number(url.searchParams.get('expires'));
  const signature = url.searchParams.get('sig') || '';
  if (!await verifyDownload(bucket, path, expires, signature)) throw new HttpError(401, 'Download link expired or invalid');
  const row = await mapping(bucket, path, '');
  if (!row || row.is_deleted) throw new HttpError(404, 'File not found');
  const driveToken = await driveAccessToken();
  const response = await driveRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(row.drive_file_id)}?alt=media`, driveToken);
  const headers = new Headers(corsHeaders);
  headers.set('Content-Type', row.mime_type || 'application/octet-stream');
  headers.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(path.split('/').at(-1) || 'download')}`);
  headers.set('Cache-Control', 'private, no-store');
  if (row.size_bytes >= 0) headers.set('Content-Length', String(row.size_bytes));
  return new Response(response.body, { status: 200, headers });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const url = new URL(req.url);
  try {
    if (url.searchParams.get('action') === 'download' && req.method === 'GET') {
      return await downloadObject(url);
    }
    const token = req.headers.get('x-app-token') || '';
    const action = req.headers.get('x-cal-storage-action') || url.searchParams.get('action') || '';
    const bucket = validateBucket(req.headers.get('x-cal-storage-bucket') || url.searchParams.get('bucket') || '');
    const path = req.headers.get('x-cal-storage-path') || url.searchParams.get('path') || '';
    await validateSession(token, action === 'upload' || action === 'remove');

    if (action === 'upload' && req.method === 'POST') {
      return json(await uploadObject(req, bucket, validateLogicalPath(path), token));
    }
    if (action === 'list' && req.method === 'GET') {
      const prefix = path ? validateLogicalPath(path).replace(/\/?$/, '/') : '';
      return json(await listObjects(bucket, prefix, token, url));
    }
    if (action === 'remove' && req.method === 'POST') {
      const body = await req.json() as { paths?: string[] };
      return json(await removeObjects(bucket, body.paths || [], token));
    }
    if (action === 'createSignedUrl' && req.method === 'GET') {
      return json(await createSignedUrl(bucket, validateLogicalPath(path), Number(req.headers.get('x-cal-storage-expires')), token));
    }
    throw new HttpError(405, 'Unsupported storage operation');
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof HttpError ? error.message : 'File operation failed';
    return json({ data: null, error: { message, statusCode: status } }, status);
  }
});

