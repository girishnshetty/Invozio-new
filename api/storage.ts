import { DatabaseSync } from 'node:sqlite';
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  chmodSync,
  readdirSync,
  statSync,
  openSync,
  writeSync,
  fsyncSync,
  closeSync,
  unlinkSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export class WorkspaceStorage {
  private database?: DatabaseSync;
  private jsonPath: string;
  lastSavedAt = '';
  lastBackupAt = '';
  backupError = '';
  readonly mode: 'sqlite' | 'json';
  constructor(
    readonly directory: string,
    mode = 'sqlite',
  ) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.mode = mode === 'json' ? 'json' : 'sqlite';
    this.jsonPath = path.join(directory, 'workspace.json');
    if (this.mode === 'sqlite') {
      this.database = new DatabaseSync(
        path.join(directory, 'workspace.sqlite'),
      );
      this.database.exec(
        'PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS records (collection TEXT NOT NULL, record_id TEXT NOT NULL, organisation_id TEXT, position INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), PRIMARY KEY(collection,record_id)); CREATE INDEX IF NOT EXISTS records_org ON records(organisation_id,collection); CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);',
      );
      try {
        for (const suffix of ['', '-wal', '-shm']) {
          const file = path.join(directory, 'workspace.sqlite' + suffix);
          if (existsSync(file)) chmodSync(file, 0o600);
        }
      } catch {}
    }
  }
  load(): Record<string, any[]> {
    if (
      this.database
        ?.prepare("SELECT value FROM metadata WHERE key='initialized'")
        .get()
    ) {
      const result: Record<string, any[]> = {};
      for (const row of this.database
        .prepare(
          'SELECT collection,payload FROM records ORDER BY collection,position',
        )
        .all() as any[])
        (result[row.collection] ||= []).push(JSON.parse(row.payload));
      return result;
    }
    if (!existsSync(this.jsonPath)) return {};
    const legacy = JSON.parse(readFileSync(this.jsonPath, 'utf8'));
    if (this.database) this.save(legacy);
    return legacy;
  }
  save(data: Record<string, any[]>) {
    if (!this.database) {
      writeFileSync(`${this.jsonPath}.tmp`, JSON.stringify(data), {
        mode: 0o600,
      });
      const wait = new Int32Array(new SharedArrayBuffer(4));
      for (let attempt = 0; ; attempt++) {
        try {
          renameSync(`${this.jsonPath}.tmp`, this.jsonPath);
          break;
        } catch (e: any) {
          if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || attempt >= 6)
            throw e;
          Atomics.wait(wait, 0, 0, 25 * (attempt + 1));
        }
      }
    } else {
      this.database.exec('BEGIN IMMEDIATE');
      try {
        this.database.exec('DELETE FROM records');
        const insert = this.database.prepare(
          'INSERT INTO records(collection,record_id,organisation_id,position,payload) VALUES(?,?,?,?,?)',
        );
        for (const [table, rows] of Object.entries(data))
          rows.forEach((row, index) =>
            insert.run(
              table,
              String(
                row.id || row.tokenHash || row.invoiceId || `${table}-${index}`,
              ),
              row.orgId || row.assignedOrgId || null,
              index,
              JSON.stringify(row),
            ),
          );
        this.database
          .prepare("INSERT OR REPLACE INTO metadata VALUES('initialized','1')")
          .run();
        this.database.exec('COMMIT');
      } catch (error) {
        this.database.exec('ROLLBACK');
        throw error;
      }
    }
    this.lastSavedAt = new Date().toISOString();
    if (this.database) {
      try {
        this.backup(false);
        this.backupError = '';
      } catch {
        this.backupError =
          'Automatic backup failed. Check storage permissions and free space.';
      }
    }
  }
  backup(force = true) {
    if (!this.database)
      throw new Error('SQLite storage is required for database backups.');
    const folder = path.join(this.directory, 'backups');
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString();
    const name = `workspace-${force ? stamp.replace(/[:.]/g, '-') : stamp.slice(0, 10)}.sqlite`;
    const target = path.join(folder, name);
    if (!existsSync(target)) {
      this.database.prepare('VACUUM INTO ?').run(target);
      try {
        chmodSync(target, 0o600);
      } catch {}
    }
    this.lastBackupAt = statSync(target).mtime.toISOString();
    return { name, createdAt: this.lastBackupAt, bytes: statSync(target).size };
  }
  status() {
    const folder = path.join(this.directory, 'backups');
    const backups = existsSync(folder)
      ? readdirSync(folder)
          .filter((f) => /^workspace-[\w.-]+\.sqlite$/.test(f))
          .map((name) => ({
            name,
            bytes: statSync(path.join(folder, name)).size,
            createdAt: statSync(path.join(folder, name)).mtime.toISOString(),
          }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 30)
      : [];
    return {
      mode: this.mode,
      lastSavedAt: this.lastSavedAt,
      lastBackupAt: backups[0]?.createdAt || '',
      backupError: this.backupError,
      backups,
      singleProcess: true,
    };
  }
  probe(writable = true, integrity = false) {
    if (this.database) {
      if (!existsSync(path.join(this.directory, 'workspace.sqlite')))
        throw new Error('Storage file is unavailable.');
      this.database.prepare('SELECT collection FROM records LIMIT 1').get();
      if (integrity) {
        const rows = this.database.prepare('PRAGMA quick_check').all();
        if (rows.some((row) => Object.values(row)[0] !== 'ok'))
          throw new Error('Database integrity check failed.');
      }
      if (writable) {
        this.database.exec('BEGIN IMMEDIATE');
        this.database.exec('ROLLBACK');
      }
    } else if (this.mode === 'sqlite') throw new Error('Storage is closed.');
    if (writable) {
      const target = path.join(this.directory, `.probe-${randomUUID()}`);
      let fd: number | undefined;
      try {
        fd = openSync(target, 'wx', 0o600);
        writeSync(fd, '1');
        fsyncSync(fd);
      } finally {
        if (fd !== undefined) {
          closeSync(fd);
          unlinkSync(target);
        }
      }
    }
    return true;
  }
  close() {
    this.database?.close();
    this.database = undefined;
  }
}
