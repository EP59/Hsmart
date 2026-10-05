import 'reflect-metadata';
import { Database } from './modules/database';
import { settings } from './config';
import { seed } from './seed';

async function main() {
  const db = await new Database().open();
  try {
    await db.migrate();
    if (process.argv[2] === 'seed') {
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
