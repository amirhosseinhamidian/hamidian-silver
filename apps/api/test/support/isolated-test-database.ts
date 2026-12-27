import { ConfigService } from '@nestjs/config';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';

const execFileAsync = promisify(execFile);

export async function createIsolatedTestDatabase(initialize?: (databaseUrl: URL) => Promise<void>) {
  const config = new ConfigService();
  const databaseUrl = new URL(config.getOrThrow<string>('DATABASE_URL'));
  const useMigratedTemplate = !initialize && process.env.HAMIDIAN_E2E_USE_MIGRATED_TEMPLATE === '1';
  if (
    useMigratedTemplate &&
    (process.env.NODE_ENV !== 'test' ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(databaseUrl.hostname) ||
      databaseUrl.searchParams.has('host'))
  ) {
    throw new Error('The migrated database template is for local E2E runs only.');
  }
  const template = useMigratedTemplate ? 'hamidian_e2e_template' : 'template0';
  const databaseName = `hamidian_wallet_test_${randomUUID().replaceAll('-', '')}`;
  databaseUrl.pathname = `/${databaseName}`;
  databaseUrl.searchParams.set('schema', 'public');

  const admin = new PrismaService(config);
  try {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}" TEMPLATE ${template}`);
  } catch (error) {
    await admin.$disconnect();
    throw error;
  }

  const db = new PrismaService(new ConfigService({ DATABASE_URL: databaseUrl.toString() }));
  const close = async () => {
    try {
      await db.$disconnect();
      await admin.$executeRawUnsafe(`DROP DATABASE "${databaseName}"`);
    } finally {
      await admin.$disconnect();
    }
  };

  try {
    if (initialize) {
      await initialize(databaseUrl);
    } else if (!useMigratedTemplate) {
      await execFileAsync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
        cwd: resolve(__dirname, '../../../..'),
        env: { ...process.env, DATABASE_URL: databaseUrl.toString() },
        timeout: 90_000,
      });
    }
    return { db, close };
  } catch (error) {
    await close();
    throw error;
  }
}
