import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { seedDatabase } from './seed-dataset.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root .env if present (works from source or compiled dist; never prints secrets).
for (const candidate of [
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../../../.env'),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.error(
      '[database:seed] DATABASE_URL is not set. Configure Supabase credentials in the root .env file and re-run.',
    );
    process.exitCode = 1;
    return;
  }

  const prisma = new PrismaClient({ log: ['warn', 'error'] });
  try {
    const stats = await seedDatabase(prisma);
    console.log('[database:seed] Seed completed (idempotent). Total table counts:', stats);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Unknown seed error';
  console.error(`[database:seed] Failed: ${message}`);
  process.exit(1);
});
