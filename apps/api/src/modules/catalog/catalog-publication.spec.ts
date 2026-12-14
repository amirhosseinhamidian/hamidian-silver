import { ProductKind, SizeMode, VariantInventoryMode } from '../../generated/prisma/enums';
import { evaluatePublication } from './catalog-publication';
import type { CatalogAttributeDefinitionDto } from './dto/catalog-attribute.dto';

const definition = (code: string, label: string): CatalogAttributeDefinitionDto => ({
  code,
  label,
  version: 1,
  source: 'MANUAL',
  kind: 'SELECT',
  unit: 'NONE',
  isActive: true,
  isRequired: true,
  sortOrder: 1,
  categoryIds: [],
  excludedCategoryIds: [],
  options: [{ code: 'yes', label: 'Yes' }],
  legacyMappings: [],
});

const variant = {
  id: 'one',
  sku: 'SILVER-ONE',
  size: null,
  lengthMm: null,
  weightGrams: null,
  inventoryMode: VariantInventoryMode.OWN,
  stock: true,
  recipe: false,
  salePriceToman: null,
  compareAtPriceToman: null,
};
const input = {
  kind: ProductKind.JEWELRY,
  eligible: true,
  name: 'Silver',
  slugAvailable: true,
  categoryResolved: true,
  salePriceToman: 10_000,
  compareAtPriceToman: null,
  primaryImages: 1,
  sizeMode: SizeMode.NONE,
  variants: [variant],
  definitions: [],
  values: new Map(),
};

describe('product publication quality', () => {
  it('counts required and applicable requirements only and treats gift recipient aliases as alternatives', () => {
    const quality = evaluatePublication({
      ...input,
      definitions: [
        definition('gift-style', 'Style'),
        definition('gift-recipient', 'Recipient'),
        definition('intended-for', 'Intended for'),
        definition('coating-type', 'Coating'),
        { ...definition('as-size', 'Size'), source: 'VARIANT_SIZE' },
        { ...definition('surface-style', 'Surface'), isRequired: false },
      ],
      values: new Map([['intended-for', { optionCode: 'yes' }]]),
    });
    expect(quality.total).toBe(11);
    expect(quality.completed).toBe(10);
    expect(quality.percent).toBe(90);
    expect(quality.blockers).toMatchObject([{ code: 'attribute:coating-type' }]);
    expect(quality.warnings).toMatchObject([{ code: 'gift:gift-style' }]);
  });

  it('requires an active size and stock for independent variants, and a recipe for a bundle', () => {
    const quality = evaluatePublication({
      ...input,
      sizeMode: SizeMode.SIZED,
      variants: [
        { ...variant, stock: false },
        {
          ...variant,
          id: 'bundle',
          sku: 'SILVER-TWO',
          inventoryMode: VariantInventoryMode.COMPONENTS,
          stock: false,
        },
      ],
    });
    expect(quality.blockers.map(({ code }) => code)).toEqual([
      'size:one',
      'stock:one',
      'size:bundle',
      'recipe:bundle',
    ]);
  });

  it('accepts a zero base price and explicit stock, with planned automatic SKU before creation only', () => {
    const fresh = { ...input, salePriceToman: 0, variants: [{ ...variant, sku: '' }] };
    expect(evaluatePublication({ ...fresh, automaticSkus: true }).percent).toBe(100);
    expect(evaluatePublication(fresh).blockers.map(({ code }) => code)).toEqual(['sku:one']);
    const duplicate = evaluatePublication({
      ...input,
      variants: [variant, { ...variant, id: 'two', sku: 'silver-one' }],
    });
    expect(duplicate.blockers.map(({ code }) => code)).toEqual(['sku:one', 'sku:two']);
  });

  it('identifies each active variant missing a required derived attribute', () => {
    const quality = evaluatePublication({
      ...input,
      variants: [variant, { ...variant, id: 'two', sku: 'SILVER-TWO', weightGrams: 2 }],
      definitions: [{ ...definition('silver-weight', 'Weight'), source: 'VARIANT_WEIGHT' }],
    });
    expect(quality.blockers).toMatchObject([
      { code: 'weight:silver-weight:one', target: 'weight', variantId: 'one' },
    ]);
  });
});
