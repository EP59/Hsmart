import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { networkInterfaces } from 'node:os';
import { config } from 'dotenv';

function findRoot() {
  let current = process.cwd();
  while (true) {
    const file = join(current, 'package.json');
    if (existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).name === 'hsmart')
      return current;
    const parent = dirname(current);
    if (parent === current) throw new Error('No se encontró la raíz de Hsmart.');
    current = parent;
  }
}
export const root = findRoot();
config({ path: join(root, '.env'), quiet: true });
export const production = process.env.NODE_ENV === 'production';
export const settings = {
  port: Number(process.env.PORT || 3001),
  origin: process.env.WEB_ORIGIN || 'http://localhost:5173',
  databaseMode: process.env.DATABASE_MODE || (production ? 'postgres' : 'embedded'),
  databaseUrl: process.env.DATABASE_URL,
  autoMigrate:
    process.env.AUTO_MIGRATE === 'true' || (!production && process.env.AUTO_MIGRATE !== 'false'),
  demo: process.env.DEMO_MODE === 'true',
  secret:
    process.env.JWT_SECRET ||
    (production ? '' : 'local-development-secret-replace-before-deployment-2026'),
};
if (
  production &&
  (settings.secret.length < 32 || settings.secret.includes('development') || settings.demo)
) {
  throw new Error('Producción requiere JWT_SECRET propio de 32+ caracteres y DEMO_MODE=false.');
}
if (production && settings.databaseMode !== 'postgres')
  throw new Error('Producción requiere PostgreSQL.');

// Allow this computer's exact frontend addresses during local development.
export const allowedOrigins = [settings.origin];
if (!production) {
  allowedOrigins.push('http://localhost:5173', 'http://127.0.0.1:5173');
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family === 'IPv4' && !address.internal)
        allowedOrigins.push(`http://${address.address}:5173`);
    }
  }
}
