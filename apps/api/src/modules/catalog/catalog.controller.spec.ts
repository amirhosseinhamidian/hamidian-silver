import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { PERMISSIONS_KEY } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { CatalogController } from './catalog.controller';

describe('CatalogController', () => {
  it('marks only storefront catalog handlers as public', () => {
    const prototype = CatalogController.prototype;

    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.listPublicCategories)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.listPublicBrands)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.listPublicProducts)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.searchPublicCatalog)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.listPublicProductSuggestions)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.listPublicSearchDiscovery)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.getPublicProduct)).toBe(true);

    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.listProducts)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.createProduct)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.getProduct)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.updateProduct)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.updateProductStatus)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.uploadProductMedia)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.reorderProductMedia)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.updateProductMedia)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.removeProductMedia)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.createProductVariant)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.updateProductVariant)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.updateSize)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.updateCategory)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.archiveCategory)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.mergeCategory)).toBeUndefined();
    expect(Reflect.getMetadata(PERMISSIONS_KEY, prototype.mergeCategory)).toEqual([
      PERMISSION_CODES.CATALOG_WRITE,
    ]);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.uploadCategoryImage)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.removeCategoryImage)).toBeUndefined();
    expect(
      Reflect.getMetadata(IS_PUBLIC_KEY, prototype.uploadCategoryFeaturedImage),
    ).toBeUndefined();
    expect(
      Reflect.getMetadata(IS_PUBLIC_KEY, prototype.removeCategoryFeaturedImage),
    ).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.updateBrand)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.archiveBrand)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.uploadBrandImage)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.removeBrandImage)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.updateCountry)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.archiveCountry)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.uploadCountryImage)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.removeCountryImage)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.uploadMedia)).toBeUndefined();
  });
});
