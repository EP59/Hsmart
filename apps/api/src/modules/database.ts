import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import { chmod, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { production, root, settings } from '../config';

export interface Sql {
  query<T = Record<string, any>>(sql: string, params?: any[]): Promise<T[]>;
}

async function prepareLocalDirectory(directory: string, isRoot = true): Promise<void> {
  await mkdir(directory, { recursive: true });
  if (isRoot) {
    await rm(join(directory, 'postmaster.pid'), { force: true }).catch(() => {});
    await rm(join(directory, 'postmaster.pid.stale'), { force: true }).catch(() => {});
  }
  if (process.platform !== 'win32') return;
  // OneDrive can mark directories and files read-only. Windows still permits writes, but
  // Emscripten interprets that attribute as a POSIX write prohibition on restart.
  if (!((await stat(directory)).mode & 0o200)) await chmod(directory, 0o700).catch(() => {});
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      await prepareLocalDirectory(fullPath, false);
    } else if (entry.isFile()) {
      const info = await stat(fullPath).catch(() => null);
      if (info && !(info.mode & 0o200)) await chmod(fullPath, 0o600).catch(() => {});
    }
  }
}

@Injectable()
export class Database implements Sql, OnModuleDestroy {
  private pg?: Pool;
  private local?: PGlite;
  private queue: Promise<unknown> = Promise.resolve();

  async open(memory = false, directory = settings.dataDir) {
    if (memory || settings.databaseMode === 'embedded') {
      await this.openLocal(memory, directory);
      return this;
    }
    try {
      this.pg = new Pool({
        connectionString: settings.databaseUrl,
        max: 10,
        connectionTimeoutMillis: 5000,
      });
      await this.pg.query('SELECT 1');
    } catch (err: any) {
      await this.pg?.end().catch(() => {});
      this.pg = undefined;
      if (err.code === '3D000' && settings.databaseUrl) {
        try {
          const url = new URL(settings.databaseUrl);
          const targetDb = url.pathname.replace(/^\//, '');
          url.pathname = '/postgres';
          const adminPool = new Pool({
            connectionString: url.toString(),
            connectionTimeoutMillis: 5000,
          });
          try {
            await adminPool.query(`CREATE DATABASE "${targetDb}"`);
          } finally {
            await adminPool.end().catch(() => {});
          }
          this.pg = new Pool({
            connectionString: settings.databaseUrl,
            max: 10,
            connectionTimeoutMillis: 5000,
          });
          await this.pg.query('SELECT 1');
          return this;
        } catch (retryErr) {
          await this.pg?.end().catch(() => {});
          this.pg = undefined;
          err = retryErr;
        }
      }
      if (!production) {
        console.warn(
          'No se pudo conectar a PostgreSQL externo; usando base de datos local embebida (.data/postgres).',
        );
        await this.openLocal(false, directory);
      } else {
        throw err;
      }
    }
    return this;
  }

  private async openLocal(memory: boolean, directory: string) {
    if (!memory) await prepareLocalDirectory(directory);
    this.local = new PGlite(memory ? undefined : directory);
    await this.local.waitReady;
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(fn, fn);
    this.queue = result.catch(() => undefined);
    return result;
  }

  async query<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T[]> {
    if (this.pg) return (await this.pg.query(sql, params)).rows;
    return this.exclusive(async () => (await this.local!.query<T>(sql, params)).rows);
  }

  async transaction<T>(fn: (sql: Sql) => Promise<T>): Promise<T> {
    if (this.pg) {
      const client = await this.pg.connect();
      try {
        await client.query('BEGIN');
        const value = await fn({ query: async (s, p) => (await client.query(s, p)).rows });
        await client.query('COMMIT');
        return value;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
    return this.exclusive(() =>
      this.local!.transaction(async (tx) =>
        fn({
          query: async <R>(s: string, p?: any[]) => (await tx.query<R>(s, p)).rows,
        }),
      ),
    );
  }

  async migrate() {
    const migrationsDir = join(root, 'database/migrations');
    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    await this.transaction(async (tx) => {
      if (this.pg) await tx.query('SELECT pg_advisory_xact_lock(482019)');
      for (const file of files) {
        const rawSql = await readFile(join(migrationsDir, file), 'utf8');
        const cleanSql = rawSql
          .split(/\r?\n/)
          .filter((line) => !line.trimStart().startsWith('--'))
          .join('\n');
        // Statements here are static project-owned DDL; queries with user input always use parameters.
        for (const statement of cleanSql
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean)) {
          await tx.query('SAVEPOINT migration_step');
          try {
            await tx.query(statement);
            await tx.query('RELEASE SAVEPOINT migration_step');
          } catch (err: any) {
            await tx.query('ROLLBACK TO SAVEPOINT migration_step');
            // Ignore "already exists" errors on re-runs so migrations are idempotent.
            if (!['42701', '42P07', '42710', '23505'].includes(err.code)) throw err;
          }
        }
      }
      await tx.query('SAVEPOINT sync_seq');
      try {
        await tx.query(
          "SELECT setval(pg_get_serial_sequence('patients', 'record_number'), GREATEST(COALESCE((SELECT MAX(record_number) FROM patients), 1), 1), true)",
        );
        await tx.query('RELEASE SAVEPOINT sync_seq');
      } catch {
        await tx.query('ROLLBACK TO SAVEPOINT sync_seq');
      }
    });
  }

  async onModuleDestroy() {
    await this.pg?.end();
    await this.local?.close();
  }
}
