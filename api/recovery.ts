import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import {
  createReadStream,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  renameSync,
  existsSync,
  readdirSync,
  lstatSync,
  unlinkSync,
} from 'node:fs';
import path from 'node:path';
import { WorkspaceStorage } from './storage';

const hashFile = async (file: string) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};
const originalName = /^[a-f0-9-]{36}\.(?:pdf|png|jpg|jpeg|csv|xlsx|json)$/i;
function regular(file: string) {
  const s = lstatSync(file);
  if (!s.isFile() || s.isSymbolicLink())
    throw new Error('Recovery files must be regular files, not links.');
  return s;
}
function readSnapshot(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const checks = db.prepare('PRAGMA quick_check').all() as any[];
    if (!checks.length || checks.some((row) => Object.values(row)[0] !== 'ok'))
      throw new Error('SQLite integrity check failed.');
    const rows = db
      .prepare(
        'SELECT collection,record_id,organisation_id,payload FROM records',
      )
      .all() as any[];
    for (const row of rows) JSON.parse(row.payload);
    return rows;
  } finally {
    db.close();
  }
}
function originals(rows: any[]) {
  return rows
    .filter((r) => r.collection === 'gst_uploads')
    .map((r) => {
      const row = JSON.parse(r.payload);
      if (
        !originalName.test(row.storageName) ||
        !/^[a-f0-9]{64}$/.test(row.sha256)
      )
        throw new Error('An original document has invalid recovery metadata.');
      return { name: row.storageName, sha256: row.sha256, orgId: row.orgId };
    });
}
export function acquireWorkspaceLease(dataDir: string) {
  const directory = path.resolve(dataDir);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'workspace.lock'),
    token = randomUUID();
  if (existsSync(file)) {
    regular(file);
    let owner: any;
    try {
      owner = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      throw new Error(
        'The workspace lock is unreadable. Resolve it offline before starting the server.',
      );
    }
    if (!Number.isSafeInteger(owner.pid) || owner.pid <= 0)
      throw new Error('Invalid workspace process lock.');
    let live = true;
    try {
      process.kill(owner.pid, 0);
    } catch (e: any) {
      if (e.code === 'ESRCH') live = false;
    }
    if (live)
      throw new Error(
        'Another process owns this data directory. Run one Invozio server per directory.',
      );
    unlinkSync(file);
  }
  writeFileSync(
    file,
    JSON.stringify({
      pid: process.pid,
      token,
      createdAt: new Date().toISOString(),
    }),
    { flag: 'wx', mode: 0o600 },
  );
  return () => {
    try {
      const value = JSON.parse(readFileSync(file, 'utf8'));
      if (value.token === token) unlinkSync(file);
    } catch {}
  };
}
export async function createRecoveryBundle(storage: WorkspaceStorage) {
  const snapshot = storage.backup(true),
    directory = path.resolve(storage.directory),
    id = `recovery-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`,
    target = path.join(directory, 'recovery', id);
  mkdirSync(path.join(target, 'gst-documents'), {
    recursive: true,
    mode: 0o700,
  });
  copyFileSync(
    path.join(directory, 'backups', snapshot.name),
    path.join(target, 'workspace.sqlite'),
  );
  const rows = readSnapshot(path.join(target, 'workspace.sqlite')),
    refs = originals(rows),
    files: any[] = [];
  if(existsSync(path.join(directory,'security.key'))){regular(path.join(directory,'security.key'));copyFileSync(path.join(directory,'security.key'),path.join(target,'security.key'));}
  for (const ref of refs) {
    const source = path.join(directory, 'gst-documents', ref.name);
    regular(source);
    const dest = path.join(target, 'gst-documents', ref.name);
    copyFileSync(source, dest);
    if ((await hashFile(dest)) !== ref.sha256)
      throw new Error(
        'Original document hash differs from its stored checksum. Backup was not completed.',
      );
  }
  for (const name of [
    'workspace.sqlite',
    ...(existsSync(path.join(target,'security.key'))?['security.key']:[]),
    ...new Set(refs.map((r) => `gst-documents/${r.name}`)),
  ]) {
    const file = path.join(target, name);
    files.push({
      name,
      bytes: regular(file).size,
      sha256: await hashFile(file),
    });
  }
  const manifest = {
    version: 1,
    id,
    createdAt: new Date().toISOString(),
    files,
  };
  writeFileSync(
    path.join(target, 'manifest.pending'),
    JSON.stringify(manifest, null, 2),
    { mode: 0o600 },
  );
  renameSync(
    path.join(target, 'manifest.pending'),
    path.join(target, 'manifest.json'),
  );
  return {
    id,
    createdAt: manifest.createdAt,
    bytes: files.reduce((sum, f) => sum + f.bytes, 0),
    fileCount: files.length,
  };
}
export function recoveryBundles(dataDir: string) {
  const dir = path.resolve(dataDir, 'recovery');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(
      (n) =>
        /^recovery-[\w.-]+$/.test(n) &&
        existsSync(path.join(dir, n, 'manifest.json')),
    )
    .map((id) => {
      try {
        const m = JSON.parse(
          readFileSync(path.join(dir, id, 'manifest.json'), 'utf8'),
        );
        return {
          id,
          createdAt: m.createdAt,
          bytes: m.files.reduce((n: number, f: any) => n + f.bytes, 0),
          fileCount: m.files.length,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a: any, b: any) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 30);
}
export async function verifyRecoveryBundle(bundle: string, orgId?: string) {
  const root = path.resolve(bundle);
  regular(path.join(root, 'manifest.json'));
  const manifest = JSON.parse(
    readFileSync(path.join(root, 'manifest.json'), 'utf8'),
  );
  if (
    manifest.version !== 1 ||
    !Array.isArray(manifest.files) ||
    manifest.files.length > 100000
  )
    throw new Error('Unsupported recovery manifest.');
  const names = new Set<string>();
  for (const item of manifest.files) {
    if (
      names.has(item.name) ||
      (item.name !== 'workspace.sqlite' && item.name !== 'security.key' &&
        !(
          item.name.startsWith('gst-documents/') &&
          originalName.test(item.name.slice(14))
        ))
    )
      throw new Error('Unsafe or duplicate recovery file path.');
    names.add(item.name);
    const file = path.join(root, item.name),
      size = regular(file).size;
    if (size !== item.bytes || (await hashFile(file)) !== item.sha256)
      throw new Error(`Recovery integrity check failed for ${item.name}.`);
  }
  if (!names.has('workspace.sqlite'))
    throw new Error('Recovery database is missing.');
  const rows = readSnapshot(path.join(root, 'workspace.sqlite'));
  for (const original of originals(rows)) {
    const key = `gst-documents/${original.name}`,
      entry = manifest.files.find((f: any) => f.name === key);
    if (!entry || entry.sha256 !== original.sha256)
      throw new Error(
        'An invoice original is missing from the recovery manifest.',
      );
  }
  return {
    verified: true,
    checkedFiles: manifest.files.length,
    workspaceRecords: rows.filter(
      (r) =>
        !orgId ||
        r.organisation_id === orgId ||
        (r.collection === 'organisations' && r.record_id === orgId),
    ).length,
    createdAt: manifest.createdAt,
    manifest,
  };
}
export async function restoreRecoveryBundle(
  bundle: string,
  targetDirectory: string,
  apply = false,
) {
  const target = path.resolve(targetDirectory),
    parent = path.dirname(target);
  if (
    target === parent ||
    target === process.cwd() ||
    target === path.dirname(process.cwd()) ||
    target === path.resolve(process.env.USERPROFILE || process.env.HOME || '/')
  )
    throw new Error('Choose a dedicated application data directory.');
  const checked = await verifyRecoveryBundle(bundle);
  if (!apply)
    return {
      applied: false,
      verified: true,
      files: checked.checkedFiles,
      target,
    };
  if (existsSync(path.join(target, 'workspace.lock'))) {
    regular(path.join(target, 'workspace.lock'));
    const owner = JSON.parse(
      readFileSync(path.join(target, 'workspace.lock'), 'utf8'),
    );
    if (!Number.isSafeInteger(owner.pid) || owner.pid <= 0)
      throw new Error('Invalid workspace process lock.');
    let live = true;
    try {
      process.kill(owner.pid, 0);
    } catch (e: any) {
      if (e.code === 'ESRCH') live = false;
    }
    if (live)
      throw new Error('Stop the application before restoring its data.');
  }
  mkdirSync(parent, { recursive: true });
  const staging = path.join(parent, `.invozio-restore-${randomUUID()}`);
  mkdirSync(staging, { mode: 0o700 });
  for (const item of checked.manifest.files) {
    const dest = path.join(staging, item.name);
    mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
    copyFileSync(path.join(path.resolve(bundle), item.name), dest);
    if (
      regular(dest).size !== item.bytes ||
      (await hashFile(dest)) !== item.sha256
    )
      throw new Error(
        'Recovery source changed during staging. Restore was not applied.',
      );
  }
  readSnapshot(path.join(staging, 'workspace.sqlite'));
  const db = new DatabaseSync(path.join(staging, 'workspace.sqlite'));
  try {
    db.prepare(
      "DELETE FROM records WHERE collection IN ('sessions','portal_tokens','reset_tokens','auth_challenges','oidc_states')",
    ).run();
    db.prepare("UPDATE records SET payload=json_set(payload,'$.revokedAt',?) WHERE collection IN ('customer_access','api_keys','api_endpoints')").run(new Date().toISOString());
    db.prepare("UPDATE records SET payload=json_set(payload,'$.status','cancelled') WHERE collection='api_deliveries' AND json_extract(payload,'$.status') IN ('sending','pending')").run();
  } finally {
    db.close();
  }
  writeFileSync(
    path.join(staging, 'restore-receipt.json'),
    JSON.stringify({
      restoredAt: new Date().toISOString(),
      sourceId: checked.manifest.id,
      sessionsInvalidated: true,
    }),
    { mode: 0o600 },
  );
  const previous = existsSync(target)
    ? `${target}-before-restore-${Date.now()}-${randomUUID().slice(0, 8)}`
    : null;
  // Both moves are within the exact selected data directory's parent; no source is deleted.
  if (previous && path.dirname(previous) !== parent)
    throw new Error('Restore archive escaped its selected parent.');
  if (previous) renameSync(target, previous);
  try {
    renameSync(staging, target);
  } catch (e) {
    if (previous && !existsSync(target)) renameSync(previous, target);
    throw e;
  }
  return {
    applied: true,
    verified: true,
    target,
    previous,
    sessionsInvalidated: true,
  };
}
