import { ValidationPipe } from '@nestjs/common';
import {
  CatalogAttributeKind as Kind,
  CatalogAttributeSource as Source,
  CatalogAttributeUnit as Unit,
} from '../../generated/prisma/enums';
import {
  attributeAppliesToCategories,
  normalizeCatalogAttributeConfig,
  normalizeLegacyAttributeValue,
  validateCatalogAttributeValue,
} from './catalog-attribute-values';
import { SetCatalogProductAttributeDto } from './dto/catalog-attribute.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { buildCatalogQualityCandidate } from './catalog-quality';

describe('typed catalog attribute rules', () => {
  it('requires an agreed registry value when supplier and catalog evidence coexist', () => {
    const definition = {
      code: 'watch-water-resistance',
      version: 1,
      label: 'مقاومت آب',
      kind: Kind.NUMBER,
      unit: Unit.BAR,
      source: Source.MANUAL,
      isActive: true,
      sortOrder: 1,
      categoryIds: [],
      excludedCategoryIds: [],
      options: [],
      legacyMappings: [{ legacyValue: '۱۰ بار (۱۰۰ متر)', value: { number: 10, unit: Unit.BAR } }],
    };
    const catalog = { source: 'catalog', key: 'مقاومت آب', legacyValue: '۱۰ بار (۱۰۰ متر)' };
    const supplier = {
      source: 'supplier:watch',
      key: 'مقاومت در برابر آب',
      legacyValue: '۱۰ بار (۱۰۰ متر)',
    };
    expect(buildCatalogQualityCandidate('product', definition, [catalog, supplier])).toMatchObject({
      state: 'candidate',
      after: { number: 10, unit: Unit.BAR },
      approved: false,
    });
    expect(
      buildCatalogQualityCandidate('product', definition, [
        catalog,
        { ...supplier, legacyValue: '۵ بار' },
      ]),
    ).toMatchObject({
      state: 'review',
      after: null,
      approved: false,
    });
  });

  it('rejects strings used as numbers or booleans at the HTTP boundary', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });
    const metadata = { type: 'body', metatype: SetCatalogProductAttributeDto } as const;
    const revision = { definitionVersion: 1, expectedRevision: 0 };
    for (const value of [{ boolean: 'false' }, { number: '925', unit: Unit.PER_MILLE }]) {
      await expect(pipe.transform({ ...revision, value }, metadata)).rejects.toThrow();
    }
    await expect(
      pipe.transform({ ...revision, value: { boolean: false } }, metadata),
    ).resolves.toMatchObject({
      value: { boolean: false },
    });
  });

  it('accepts only the configured unit, bounds and shape', () => {
    const fineness = { kind: Kind.NUMBER, unit: Unit.PER_MILLE, options: [] };
    expect(validateCatalogAttributeValue(fineness, { number: 925, unit: Unit.PER_MILLE })).toEqual({
      number: 925,
      unit: Unit.PER_MILLE,
    });
    expect(() =>
      validateCatalogAttributeValue(fineness, { number: 925, unit: Unit.GRAM }),
    ).toThrow();
    expect(() =>
      validateCatalogAttributeValue(fineness, { number: 1001, unit: Unit.PER_MILLE }),
    ).toThrow();
    const length = { kind: Kind.RANGE, unit: Unit.MILLIMETER, options: [] };
    expect(() =>
      validateCatalogAttributeValue(length, { min: 240, max: 200, unit: Unit.MILLIMETER }),
    ).toThrow();
    expect(
      validateCatalogAttributeValue(
        { kind: Kind.BOOLEAN, unit: Unit.NONE, options: [] },
        { boolean: false },
      ),
    ).toEqual({ boolean: false });
  });

  it('accepts legacy requests and rejects malformed or duplicated values in the unified form', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });
    const metadata = { type: 'body', metatype: UpdateProductDto } as const;
    const item = {
      code: 'silver-fineness',
      definitionVersion: 1,
      expectedRevision: 0,
      value: { number: 925, unit: Unit.PER_MILLE },
    };
    await expect(pipe.transform({ name: 'Legacy product' }, metadata)).resolves.toMatchObject({
      name: 'Legacy product',
    });
    for (const typedAttributes of [
      null,
      [null],
      [item, item],
      [{ ...item, value: { number: '925', unit: Unit.PER_MILLE } }],
    ]) {
      await expect(pipe.transform({ typedAttributes }, metadata)).rejects.toThrow();
    }
    await expect(pipe.transform({ typedAttributes: [item] }, metadata)).resolves.toMatchObject({
      typedAttributes: [item],
    });
  });

  it('validates unique option codes and legacy mappings against the same contract', () => {
    const config = {
      label: 'بند',
      kind: Kind.MULTI_SELECT,
      unit: Unit.NONE,
      source: Source.MANUAL,
      isActive: true,
      sortOrder: 1,
      categoryIds: [],
      excludedCategoryIds: [],
      options: [
        { code: 'steel', label: 'استیل' },
        { code: 'leather', label: 'چرم' },
      ],
      legacyMappings: [
        { legacyValue: ' چرم و استيل ', value: { optionCodes: ['steel', 'leather'] } },
      ],
    };
    expect(normalizeCatalogAttributeConfig(config).legacyMappings[0]).toEqual({
      legacyValue: 'چرم و استيل',
      value: { optionCodes: ['leather', 'steel'] },
    });
    expect(normalizeLegacyAttributeValue('چرم و استيل')).toBe(
      normalizeLegacyAttributeValue('چرم و استیل'),
    );
    expect(() =>
      normalizeCatalogAttributeConfig({
        ...config,
        legacyMappings: [{ legacyValue: 'فلز', value: { optionCodes: ['metal'] } }],
      }),
    ).toThrow();
    expect(() =>
      normalizeCatalogAttributeConfig({ ...config, source: Source.VARIANT_SIZE }),
    ).toThrow();
  });

  it('inherits activation, respects excluded branches and permits explicit descendants', () => {
    const categories = new Map([
      ['root', { id: 'root', parentId: null }],
      ['excluded', { id: 'excluded', parentId: 'root' }],
      ['allowed-again', { id: 'allowed-again', parentId: 'excluded' }],
      ['sibling', { id: 'sibling', parentId: 'root' }],
    ]);
    const definition = {
      isActive: true,
      categoryIds: ['root', 'allowed-again'],
      excludedCategoryIds: ['excluded'],
    };
    expect(attributeAppliesToCategories(definition, ['excluded'], categories)).toBe(false);
    expect(attributeAppliesToCategories(definition, ['allowed-again'], categories)).toBe(true);
    expect(attributeAppliesToCategories(definition, ['sibling'], categories)).toBe(true);
    expect(
      attributeAppliesToCategories({ ...definition, isActive: false }, ['sibling'], categories),
    ).toBe(false);
  });
});
