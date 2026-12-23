import { defineConfig } from 'drizzle-kit';

// Used only by `npm run db:generate` (drizzle-kit) on the development machine.
export default defineConfig({
  dialect: 'sqlite',
  driver: 'expo',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
