import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { createIsolatedTestDatabase } from './isolated-test-database';

const exec = promisify(execFile);
const fixtureDatabase = /^hamidian_wallet_test_[a-f0-9]{32}$/;

function postgres(program: string, database: string, url: URL, args: string[]) {
  const host = url.searchParams.get('host') ?? url.hostname;
  if (
    !fixtureDatabase.test(database) ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    (!['localhost', '127.0.0.1'].includes(host) && !host.startsWith('/'))
  ) {
    throw new Error('Restore rehearsal requires a disposable local PostgreSQL test database.');
  }
  return exec(program, ['--no-password', '--dbname', database, ...args], {
    env: {
      PATH: process.env.PATH,
      PGHOST: host,
      PGPORT: url.port || '5432',
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGCONNECT_TIMEOUT: '5',
    },
    timeout: 30_000,
  });
}

async function checksum(path: string) {
  return createHash('sha256')
    .update(await readFile(path))
    .digest('hex');
}

export async function startFestivalRestoreRehearsal(db: PrismaService, productId: string) {
  if (process.env.MCR_RELEASE_REHEARSAL !== '1') return;
  const connection = new URL(process.env.DATABASE_URL!);
  const [{ database }] = await db.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;
  const root = await mkdtemp(join(tmpdir(), 'hamidian-mcr-t45-'));
  const close = () => rm(root, { recursive: true, force: true });
  try {
    const mediaRoot = join(root, 'media');
    await mkdir(mediaRoot);
    const name = 'mcr-t45-signature.png';
    const bytes = await readFile(
      resolve(__dirname, '../../../storefront/public/brand/hamidian-signature.png'),
    );
    const media = await db.media.create({
      data: {
        storageKey: name,
        mimeType: 'image/png',
        sizeBytes: bytes.length,
        productMedia: { create: { productId, isPrimary: true } },
      },
    });
    await writeFile(join(mediaRoot, name), bytes);
    const dump = join(root, 'db.dump');
    const archive = join(root, 'media.tar.gz');
    await postgres('pg_dump', database, connection, ['--format=custom', '--file', dump]);
    await exec('tar', ['-czf', archive, '-C', mediaRoot, '.']);
    const digests = await Promise.all([checksum(dump), checksum(archive)]);
    return {
      close,
      async restore(checkState: (restored: PrismaService) => Promise<void>) {
        expect(await Promise.all([checksum(dump), checksum(archive)])).toEqual(digests);
        const restored = await createIsolatedTestDatabase(async (url) => {
          await postgres('pg_restore', url.pathname.slice(1), url, [
            '--no-owner',
            '--no-acl',
            '--exit-on-error',
            '--single-transaction',
            dump,
          ]);
        });
        try {
          const extracted = join(root, 'restored-media');
          await mkdir(extracted);
          await exec('tar', ['-xzf', archive, '-C', extracted]);
          const link = await restored.db.productMedia.findUniqueOrThrow({
            where: { productId_mediaId: { productId, mediaId: media.id } },
            include: { media: true },
          });
          expect(link.media.storageKey).toBe(name);
          expect(await readFile(join(extracted, link.media.storageKey))).toEqual(bytes);
          await checkState(restored.db);
          process.stdout.write(
            'MCR-T45: isolated database and referenced media restored; post-backup writes remained on the original database.\n',
          );
        } finally {
          await restored.close();
        }
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
