#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const DEFAULT_BUCKETS = ['certificates', 'repair-docs', 'standard-weight-certs', 'calibration-work-batches'];

function argsFrom(argv) {
  const result = { buckets: [], dryRun: false, verifyOnly: false, state: '.google-drive-migration-state.json', report: 'google-drive-migration-report.json' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') result.dryRun = true;
    else if (arg === '--verify-only') result.verifyOnly = true;
    else if (arg === '--bucket') result.buckets.push(argv[++i]);
    else if (arg === '--state') result.state = argv[++i];
    else if (arg === '--report') result.report = argv[++i];
    else if (arg === '--help') result.help = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!result.buckets.length) result.buckets = [...DEFAULT_BUCKETS];
  if (result.buckets.some((bucket) => !DEFAULT_BUCKETS.includes(bucket))) throw new Error('Unsupported bucket. Allowed: ' + DEFAULT_BUCKETS.join(', '));
  return result;
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function quotePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

async function requestJson(url, init = {}) {
  const response = await fetch(url, init);
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return payload;
}

async function googleToken() {
  const body = new URLSearchParams({
    client_id: required('GOOGLE_DRIVE_CLIENT_ID'),
    client_secret: required('GOOGLE_DRIVE_CLIENT_SECRET'),
    refresh_token: required('GOOGLE_DRIVE_REFRESH_TOKEN'),
    grant_type: 'refresh_token',
  });
  const payload = await requestJson('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  });
  return payload.access_token;
}

async function listBucket(bucket, prefix = '') {
  const url = `${required('SUPABASE_URL')}/storage/v1/object/list/${encodeURIComponent(bucket)}`;
  const output = [];
  for (let offset = 0; ; offset += 1000) {
    const entries = await requestJson(url, {
      method: 'POST',
      headers: { apikey: required('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${required('SUPABASE_SERVICE_ROLE_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    for (const entry of entries || []) {
      if (entry.name === '.emptyFolderPlaceholder') continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (!entry.id && !entry.metadata) {
        output.push(...await listBucket(bucket, path));
      } else {
        output.push({ bucket, path, name: entry.name, size: Number(entry.metadata?.size || 0), mimeType: entry.metadata?.mimetype || 'application/octet-stream' });
      }
    }
    if (!entries || entries.length < 1000) break;
  }
  return output;
}

async function downloadSupabaseObject(object, target) {
  const url = `${required('SUPABASE_URL')}/storage/v1/object/${encodeURIComponent(object.bucket)}/${quotePath(object.path)}`;
  const response = await fetch(url, { headers: { apikey: required('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${required('SUPABASE_SERVICE_ROLE_KEY')}` } });
  if (!response.ok || !response.body) throw new Error(`Supabase download failed (${response.status})`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(target));
}

async function sha256File(path) {
  const hash = createHash('sha256');
  const stream = await import('node:fs').then((fs) => fs.createReadStream(path));
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

async function driveJson(url, token, init = {}) {
  return requestJson(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
}

async function findDriveObject(storageKey, token) {
  const q = `trashed = false and appProperties has { key='cal_storage_key' and value='${storageKey}' }`;
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('q', q);
  url.searchParams.set('fields', 'files(id,name,mimeType,size)');
  url.searchParams.set('pageSize', '10');
  const response = await driveJson(url.href, token);
  return response.files?.[0] || null;
}

async function uploadDriveObject(object, sourcePath, storageKey, existing, token, folderId) {
  const size = (await import('node:fs/promises')).stat(sourcePath).then((stat) => stat.size);
  const byteLength = await size;
  const metadata = {
    name: object.path.split('/').at(-1) || basename(object.path),
    appProperties: { cal_storage_key: storageKey, cal_bucket: object.bucket },
    ...(!existing ? { parents: [folderId] } : {}),
  };
  const startUrl = existing
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existing.id)}?uploadType=resumable&fields=id,name,mimeType,size`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size';
  const start = await fetch(startUrl, {
    method: existing ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': object.mimeType,
      'X-Upload-Content-Length': String(byteLength),
    },
    body: JSON.stringify(metadata),
  });
  if (!start.ok) throw new Error(`Drive upload session failed (${start.status})`);
  const sessionUrl = start.headers.get('location');
  if (!sessionUrl) throw new Error('Drive did not return an upload session');
  const { createReadStream } = await import('node:fs');
  const upload = await fetch(sessionUrl, {
    method: 'PUT',
    headers: { 'Content-Type': object.mimeType, 'Content-Length': String(byteLength) },
    body: createReadStream(sourcePath),
    duplex: 'half',
  });
  const payload = await upload.json().catch(() => null);
  if (!upload.ok || !payload?.id) throw new Error(payload?.error?.message || `Drive upload failed (${upload.status})`);
  return payload;
}

async function downloadDriveObject(fileId, target, token) {
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok || !response.body) throw new Error(`Drive verification download failed (${response.status})`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(target));
}

async function readMapping(bucket, path) {
  const query = new URLSearchParams({ select: 'drive_file_id,size_bytes,sha256,verification_status,is_deleted', bucket_id: `eq.${bucket}`, object_path: `eq.${path}`, limit: '1' });
  const rows = await requestJson(`${required('SUPABASE_URL')}/rest/v1/google_drive_objects?${query}`, {
    headers: { apikey: required('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${required('SUPABASE_SERVICE_ROLE_KEY')}` },
  });
  return rows?.[0] || null;
}

async function driveRootFolderId(token, driveToken) {
  const base = `${required('SUPABASE_URL')}/rest/v1/google_drive_settings`;
  const headers = { apikey: required('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${required('SUPABASE_SERVICE_ROLE_KEY')}` };
  const query = new URLSearchParams({ select: 'setting_value', setting_key: 'eq.root_folder_id', limit: '1' });
  const rows = await requestJson(`${base}?${query}`, { headers });
  if (rows?.[0]?.setting_value) return rows[0].setting_value;
  const findUrl = new URL('https://www.googleapis.com/drive/v3/files');
  findUrl.searchParams.set('q', "trashed = false and appProperties has { key='calibration_storage_root' and value='v1' }");
  findUrl.searchParams.set('fields', 'files(id,name,mimeType)');
  findUrl.searchParams.set('pageSize', '1');
  const found = await driveJson(findUrl.href, driveToken);
  let folder = found.files?.[0];
  if (!folder) {
    folder = await driveJson('https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType', driveToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Calibration System Files',
        mimeType: 'application/vnd.google-apps.folder',
        parents: ['root'],
        appProperties: { calibration_storage_root: 'v1' },
      }),
    });
  }
  if (!folder.id) throw new Error('Drive did not confirm the application folder');
  await requestJson(`${base}?on_conflict=setting_key`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ setting_key: 'root_folder_id', setting_value: folder.id }),
  });
  const saved = await requestJson(`${base}?${query}`, { headers });
  return saved?.[0]?.setting_value || folder.id;
}

async function saveMapping(object, file, checksum) {
  const query = new URLSearchParams({ on_conflict: 'bucket_id,object_path' });
  await requestJson(`${required('SUPABASE_URL')}/rest/v1/google_drive_objects?${query}`, {
    method: 'POST',
    headers: {
      apikey: required('SUPABASE_SERVICE_ROLE_KEY'),
      Authorization: `Bearer ${required('SUPABASE_SERVICE_ROLE_KEY')}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({
      bucket_id: object.bucket,
      object_path: object.path,
      drive_file_id: file.id,
      mime_type: file.mimeType || object.mimeType,
      size_bytes: Number(file.size || object.size),
      sha256: checksum,
      verification_status: 'verified',
      is_deleted: false,
      verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
  });
}

async function saveProgress(statePath, state, object, result) {
  state.objects[`${object.bucket}/${object.path}`] = result;
  await writeFile(statePath, JSON.stringify(state, null, 2), 'utf8');
}

async function main() {
  const options = argsFrom(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node tools/google-drive-migrate.mjs [--dry-run] [--verify-only] [--bucket name] [--state file] [--report file]');
    return;
  }
  required('SUPABASE_URL');
  required('SUPABASE_SERVICE_ROLE_KEY');
  if (!options.dryRun) {
    required('GOOGLE_DRIVE_CLIENT_ID');
    required('GOOGLE_DRIVE_CLIENT_SECRET');
    required('GOOGLE_DRIVE_REFRESH_TOKEN');
  }
  const state = await readFile(options.state, 'utf8').then(JSON.parse).catch(() => ({ objects: {} }));
  const report = { startedAt: new Date().toISOString(), dryRun: options.dryRun, verifyOnly: options.verifyOnly, buckets: {}, failures: [] };
  const tempDir = await mkdtemp(join(tmpdir(), 'cal-drive-migration-'));
  let token = '';
  if (!options.dryRun) token = await googleToken();
  try {
    if (!options.dryRun) report.driveFolderId = await driveRootFolderId(required('SUPABASE_SERVICE_ROLE_KEY'), token);
    for (const bucket of options.buckets) {
      const objects = await listBucket(bucket);
      const bucketReport = report.buckets[bucket] = { totalObjects: objects.length, totalBytes: objects.reduce((sum, item) => sum + item.size, 0), copied: 0, verified: 0, skipped: 0, failed: 0 };
      console.log(`${bucket}: ${objects.length} files, ${bucketReport.totalBytes} bytes`);
      for (const [index, object] of objects.entries()) {
        const key = `${object.bucket}/${object.path}`;
        const itemReport = { bucket: object.bucket, path: object.path, size: object.size, sourceSha256: null, driveSha256: null, status: 'pending', error: null };
        if (options.dryRun) {
          itemReport.status = 'dry-run';
          bucketReport.skipped += 1;
          await saveProgress(options.state, state, object, itemReport);
          continue;
        }
        const sourceFile = join(tempDir, `${index}-source`);
        const destinationFile = join(tempDir, `${index}-drive`);
        try {
          await downloadSupabaseObject(object, sourceFile);
          const sourceHash = await sha256File(sourceFile);
          itemReport.sourceSha256 = sourceHash;
          const current = await readMapping(bucket, object.path);
          let driveFile = current?.drive_file_id && !current.is_deleted ? { id: current.drive_file_id } : null;
          if (!driveFile) {
            const storageKey = createHash('sha256').update(key).digest('hex');
            driveFile = await findDriveObject(storageKey, token);
          }
          if (options.verifyOnly) {
            if (!driveFile) throw new Error('Drive mapping/file not found');
          } else if (current?.verification_status === 'verified' && current.sha256 === sourceHash && Number(current.size_bytes) === object.size) {
            itemReport.status = 'already-verified';
            bucketReport.skipped += 1;
            bucketReport.verified += 1;
            await saveProgress(options.state, state, object, itemReport);
            await rm(sourceFile, { force: true });
            continue;
          } else {
            driveFile = await uploadDriveObject(object, sourceFile, createHash('sha256').update(key).digest('hex'), driveFile, token, report.driveFolderId);
            itemReport.copied = true;
            bucketReport.copied += 1;
          }
          await downloadDriveObject(driveFile.id, destinationFile, token);
          const driveHash = await sha256File(destinationFile);
          itemReport.driveSha256 = driveHash;
          if (sourceHash !== driveHash) throw new Error('SHA-256 checksum mismatch');
          const stat = await (await import('node:fs/promises')).stat(destinationFile);
          if (stat.size !== object.size) throw new Error(`Size mismatch (source ${object.size}, Drive ${stat.size})`);
          await saveMapping(object, driveFile, sourceHash);
          itemReport.status = 'verified';
          bucketReport.verified += 1;
        } catch (error) {
          itemReport.status = 'failed';
          itemReport.error = String(error.message || error);
          report.failures.push({ bucket, path: object.path, error: itemReport.error });
          bucketReport.failed += 1;
        } finally {
          await rm(sourceFile, { force: true }).catch(() => {});
          await rm(destinationFile, { force: true }).catch(() => {});
          await saveProgress(options.state, state, object, itemReport);
          console.log(`${bucketReport.verified + bucketReport.failed}/${objects.length} ${key}: ${itemReport.status}`);
        }
      }
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
  report.completedAt = new Date().toISOString();
  await writeFile(options.report, JSON.stringify(report, null, 2), 'utf8');
  console.log(`Report saved to ${options.report}`);
  if (report.failures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
