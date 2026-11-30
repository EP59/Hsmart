import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { settings } from '../config';
import type { Database } from './database';

// Parents before children, so a restore satisfies every foreign key.
const TABLES = [
  'users',
  'patients',
  'admissions',
  'beds',
  'assignments',
  'cleaning_tasks',
  'audit_log',
  'outbox',
  'idempotency',
  'clinical_notes',
  'vital_signs',
  'media_attachments',
  'triage_records',
  'lab_orders',
  'lab_order_items',
  'prescriptions',
  'prescription_items',
  'diagnoses',
  'radiology_orders',
  'health_items',
  'clinical_alerts',
  'appointments',
  'medications',
  'stock_moves',
  'administrations',
  'consents',
  'service_prices',
  'charges',
  'claims',
  'payments',
];
const KEEP = 14;
const PATTERN = /^hsmart-.*\.json\.gz$/;

export async function listBackups(dir = settings.backupDir) {
  return (await readdir(dir).catch(() => [] as string[]))
    .filter((f) => PATTERN.test(f))
    .sort()
    .reverse();
}
export async function backup(db: Database, dir = settings.backupDir) {
  const content = await db.transaction(async (tx) => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    const tables: string[] = [];
    for (const t of TABLES) {
      const [{ rows }] = await tx.query(
        `SELECT COALESCE(json_agg(t),'[]'::json)::text AS rows FROM ${t} t`,
      );
      tables.push(`${JSON.stringify(t)}:${rows}`);
    }
    return `{${tables.join(',')}}`;
  });
  await mkdir(dir, { recursive: true });
  const name = `hsmart-${new Date().toISOString().replace(/[:.]/g, '-')}.json.gz`;
  // Written under another name first, so an interrupted copy never looks complete.
  await writeFile(join(dir, `${name}.tmp`), await promisify(gzip)(content), { mode: 0o600 });
  await rename(join(dir, `${name}.tmp`), join(dir, name));
  for (const old of (await listBackups(dir)).slice(KEEP)) await rm(join(dir, old));
  return name;
}
/** Replaces ALL data with the content of a backup. Only available from the command line. */
export async function restore(db: Database, file: string) {
  const data = JSON.parse((await promisify(gunzip)(await readFile(file))).toString('utf8'));
  if (TABLES.some((t) => !Array.isArray(data[t]))) throw new Error('El respaldo está incompleto.');
  await db.transaction(async (tx) => {
    await tx.query(`TRUNCATE ${TABLES.join(',')} CASCADE`);
    for (const t of TABLES)
      await tx.query(
        `INSERT INTO ${t} SELECT * FROM json_populate_recordset(NULL::${t},$1::json)`,
        [JSON.stringify(data[t])],
      );
  });
  await db.migrate();
}
export function startBackups(db: Database) {
  const run = async () => {
    const day = `hsmart-${new Date().toISOString().slice(0, 10)}`;
    if ((await listBackups()).some((f) => f.startsWith(day))) return;
    await backup(db);
  };
  const safe = () =>
    void run().catch((e) => console.error('No se pudo crear el respaldo:', e.message));
  safe();
  setInterval(safe, 60 * 60_000).unref();
}
