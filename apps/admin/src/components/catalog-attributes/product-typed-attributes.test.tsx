import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ProductTypedAttributes } from './product-typed-attributes';
import type { ProductTypedAttribute } from '@/lib/catalog/catalog-attribute-model';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/ui/select', () => ({
  Select: ({
    id,
    value,
    options,
    onValueChange,
  }: {
    id: string;
    value: string;
    options: readonly { label: string; value: string }[];
    onValueChange: (value: string) => void;
  }) => (
    <select id={id} value={value} onChange={(event) => onValueChange(event.currentTarget.value)}>
      <option value="" />
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));
afterEach(() => vi.unstubAllGlobals());

it.each([1, 2])(
  'adds configured gift options to a value saved with version %i',
  async (version) => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({}));
    vi.stubGlobal('fetch', fetchMock);
    const item: ProductTypedAttribute = {
      definition: {
        code: 'gift-recipient',
        label: 'گیرنده هدیه',
        version: 2,
        source: 'MANUAL',
        kind: 'MULTI_SELECT',
        unit: 'NONE',
        categoryIds: [],
        excludedCategoryIds: [],
        options: [
          { code: 'mother', label: 'مادر' },
          { code: 'friend', label: 'دوست' },
          { code: 'colleague', label: 'همکار' },
          { code: 'hidden', label: 'گزینهٔ غیرفعال' },
        ],
        legacyMappings: [],
        isActive: true,
        isRequired: false,
        sortOrder: 1,
      },
      value: { optionCodes: ['mother'] },
      legacyValue: null,
      revision: 2,
      definitionVersion: version,
    };
    render(
      <ProductTypedAttributes
        productId="product"
        items={[item]}
        failed={false}
        giftFields={[{ definition: item.definition, choices: item.definition.options.slice(0, 3) }]}
      />,
    );
    expect(screen.getByRole('button', { name: 'برداشتن مادر' })).toBeInTheDocument();
    const dropdown = screen.getByLabelText('مقدار گیرنده هدیه');
    expect(screen.queryByRole('option', { name: 'گزینهٔ غیرفعال' })).toBeNull();
    for (const [value, label] of [
      ['friend', 'دوست'],
      ['colleague', 'همکار'],
    ]) {
      fireEvent.change(dropdown, { target: { value } });
      expect(screen.queryByRole('option', { name: label })).toBeNull();
      expect(screen.getByRole('button', { name: `برداشتن ${label}` })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: 'برداشتن دوست' }));
    expect(screen.getByRole('option', { name: 'دوست' })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ مقدار' }));
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [path, request] = fetchMock.mock.calls[0];
    expect(path).toBe('/api/catalog/products/product/typed-attributes/gift-recipient');
    expect(JSON.parse(request.body)).toEqual({
      definitionVersion: 2,
      expectedRevision: 2,
      value: { optionCodes: ['mother', 'colleague'] },
    });
  },
);
