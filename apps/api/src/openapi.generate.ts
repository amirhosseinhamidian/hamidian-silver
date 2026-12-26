import { NestFactory } from '@nestjs/core';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const OPENAPI_OUTPUT_PATH = resolve(process.cwd(), '../../packages/contracts/openapi.json');

function configureOpenApiEnvironment(): void {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL ??= 'postgresql://openapi:openapi@127.0.0.1:5432/openapi';
  process.env.OTP_PEPPER ??= 'openapi-contract-generation-placeholder-0001';
  process.env.SMS_PROVIDER = 'disabled';
  process.env.PAYMENT_PROVIDER = 'disabled';
  process.env.SHIPPING_PROVIDER = 'disabled';
}

function contractForComparison(serialized: string): unknown {
  // OpenAPI object keys, required properties and enum values have no semantic order.
  return JSON.parse(serialized, (key: string, value: unknown) => {
    if (
      (key === 'required' || key === 'enum') &&
      Array.isArray(value) &&
      value.every((item) => typeof item === 'string')
    ) {
      return [...value].sort();
    }

    return value;
  });
}

async function generateOpenApiDocument(): Promise<void> {
  configureOpenApiEnvironment();

  const [{ AppModule }, { configureApiRouting }, { createOpenApiDocument }] = await Promise.all([
    import('./app.module.js'),
    import('./app.setup.js'),
    import('./openapi.js'),
  ]);

  const app = await NestFactory.create(AppModule, {
    logger: false,
    abortOnError: false,
  });

  try {
    configureApiRouting(app);

    const document = createOpenApiDocument(app);
    const serialized = `${JSON.stringify(document, null, 2)}\n`;
    const existing = await readFile(OPENAPI_OUTPUT_PATH, 'utf8').catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      },
    );

    if (
      existing !== null &&
      isDeepStrictEqual(contractForComparison(serialized), contractForComparison(existing))
    ) {
      return;
    }

    await mkdir(dirname(OPENAPI_OUTPUT_PATH), {
      recursive: true,
    });

    await writeFile(OPENAPI_OUTPUT_PATH, serialized, 'utf8');
  } finally {
    await app.close();
  }
}

void generateOpenApiDocument().catch((error: unknown) => {
  console.error('OpenAPI generation failed.', error);
  process.exitCode = 1;
});
