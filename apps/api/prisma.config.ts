import { defineConfig } from 'prisma/config';
import { loadEnvFile } from '@markethub/config';

// Same root .env as the API/worker; shell/CI/container env still wins.
loadEnvFile();

// Migrations always use the owner role from MIGRATE_DATABASE_URL.
const datasourceUrl =
  process.env['MIGRATE_DATABASE_URL'] ?? process.env['DATABASE_URL'];

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  ...(datasourceUrl ? { datasource: { url: datasourceUrl } } : {}),
});
