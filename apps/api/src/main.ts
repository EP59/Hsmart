import { createApplication } from './application';
import { settings } from './config';

async function bootstrap() {
  const app = await createApplication();
  await app.listen(settings.port, '0.0.0.0');
  console.log(
    `Hsmart API lista en http://localhost:${settings.port}/api/health (${settings.databaseMode})`,
  );
}

void bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
