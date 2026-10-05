import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import { chmod, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { root, settings } from '../config';

export interface Sql {
  query<T = Record<string, any>>(sql: string, params?: any[]): Promise<T[]>;
}

async function prepareLocalDirectory(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  if (process.platform !== 'win32') return;
  // OneDrive can mark directories read-only. Windows still permits writes, but
  // Emscripten interprets that attribute as a POSIX write prohibition on restart.
  // Normalize only directories owned by this database; do not modify ACLs or files.
  if (!((await stat(directory)).mode & 0o200)) await chmod(directory, 0o700);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      await prepareLocalDirectory(join(directory, entry.name));
    }
  }
}
@Injectable()
export class Database implements Sql, OnModuleDestroy {
  private pg?: Pool;
  private local?: PGlite;
  private queue: Promise<unknown> = Promise.resolve();
  get isPostgres() {
    return Boolean(this.pg);
  }
  async open(memory = false, directory = join(root, '.data', 'postgres')) {
    if (memory || settings.databaseMode === 'embedded') {
      const { PGlite } = await import('@electric-sql/pglite');
      if (!memory) await prepareLocalDirectory(directory);
      this.local = new PGlite(memory ? undefined : directory);
      await this.local.waitReady;
    } else {
      this.pg = new Pool({
        connectionString: settings.databaseUrl,
        max: settings.serverless ? 3 : 10,
        connectionTimeoutMillis: 10000,
        idleTimeoutMillis: settings.serverless ? 5000 : 30000,
        allowExitOnIdle: settings.serverless,
      });
      this.pg.on('error', () =>
        console.error('La conexión inactiva con PostgreSQL se interrumpió.'),
      );
      await this.pg.query('SELECT 1');
    }
    return this;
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
    const sql = await readFile(join(root, 'database/migrations/001_initial.sql'), 'utf8');
    await this.transaction(async (tx) => {
      if (this.pg) await tx.query('SELECT pg_advisory_xact_lock(482019)');
      // Statements here are static project-owned DDL; queries with user input always use parameters.
      for (const statement of sql.split(';').filter((s) => s.trim())) await tx.query(statement);
    });
  }
  async onModuleDestroy() {
    await this.pg?.end();
    await this.local?.close();
  }
}
