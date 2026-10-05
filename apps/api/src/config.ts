import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config } from 'dotenv';
import { readEnvironment } from './environment';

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
export const root = process.env.VERCEL === '1' ? process.cwd() : findRoot();
if (process.env.VERCEL !== '1') config({ path: join(root, '.env'), quiet: true });
export const settings = readEnvironment(process.env);
export const production = settings.production;
