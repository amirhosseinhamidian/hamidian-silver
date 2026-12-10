import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { readWatchSunsetPreflight } from '../src/modules/catalog/watch-sunset-operation';

async function main() {
  const [sourceId, ...extraArgs] = process.argv.slice(2);
  const databaseUrl = process.env.WCS_PREFLIGHT_DATABASE_URL;
  if (!sourceId || extraArgs.length || !databaseUrl) {
    console.error('Set WCS_PREFLIGHT_DATABASE_URL and pass exactly one source UUID.');
    process.exitCode = 1;
    return;
  }

  const db = new PrismaService(new ConfigService({ DATABASE_URL: databaseUrl }));
  try {
    const review = await readWatchSunsetPreflight(db, sourceId);
    console.log(JSON.stringify(review, null, 2));
    if (review.blockers.length) process.exitCode = 2;
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : '';
  const inputErrors = ['INVALID_WATCH_SUNSET_SOURCE_ID', 'SOURCE_IDENTITY_MISMATCH'];
  console.error(inputErrors.includes(message) ? message : 'Watch sunset preflight failed.');
  process.exitCode = 1;
});
