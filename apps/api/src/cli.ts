import 'reflect-metadata';
import { resolve } from 'node:path';
import { Database } from './modules/database';
import { backup, restore } from './modules/backup';
import { settings } from './config';
import { seed } from './seed';

async function main() {
  const [command, file, confirmation] = process.argv.slice(2);
  const db = await new Database().open();
  try {
    await db.migrate();
    if (command === 'backup') {
      console.log(`Respaldo creado: ${resolve(settings.backupDir, await backup(db))}`);
      return;
    }
    if (command === 'restore') {
      if (!file || confirmation !== 'CONFIRMAR')
        throw new Error(
          'Restaurar reemplaza TODOS los datos. Uso: npm run db:restore -- <archivo> CONFIRMAR',
        );
      await restore(db, resolve(process.env.INIT_CWD || process.cwd(), file));
      console.log('Respaldo restaurado.');
      return;
    }
    if (command === 'seed') {
      if (!settings.demo) throw new Error('Los datos ficticios requieren DEMO_MODE=true.');
      await seed(db);
    }
    console.log('Base de datos preparada.');
  } finally {
    await db.onModuleDestroy();
  }
}
void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
