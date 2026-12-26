'use client';

import { ProductSourcingFields } from './product-sourcing-fields';
import type { loadProductSourcing } from '@/lib/suppliers/suppliers-data';
import type { ProductSourcingInput } from '@/lib/suppliers/suppliers-model';

import type { ProductStorefrontPreview } from '@hamidian/contracts';
import { ProductLivePreview } from './product-live-preview';
import {
  projectProductForm,
  readFormPreviewImages,
  readProductPreview,
} from '@/lib/catalog/product-storefront-preview';
import { useRouter } from 'next/navigation';
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from 'react';

import {
  createSeoEditorValue,
  isValidSeoCanonicalPath,
  SeoEditor,
  seoEditorPayload,
} from '@/components/seo/seo-editor';
import {
  ProductAttributeFields,
  type TypedFieldInput,
} from '@/components/catalog-attributes/product-attribute-fields';
import { ProductAttributeQuickInput } from '@/components/catalog-attributes/product-attribute-quick-input';
import { ProductGiftFields } from '@/components/catalog-attributes/product-gift-fields';
import {
  parseInitialStockQuantity,
  ProductInitialStockFields,
} from '@/components/products/product-initial-stock-fields';
import { ProductPriceCalculator } from '@/components/products/product-price-calculator';
import { ProductImageGallery } from '@/components/products/product-image-gallery';
import { ProductPaste } from '@/components/products/product-paste';
import { ProductIdentityReview } from './product-identity-review';
import { ProductPublicationReport } from './product-publication-report';
import {
  fetchPublicationQuality,
  publicationError,
  type PublicationPreview,
  type PublicationQuality,
} from '@/lib/catalog/product-publication';
import {
  ProductFormTemplatePicker,
  ProductTemplatePreview,
  type TemplateConflict,
  type TemplatePreview,
} from './product-form-template-picker';
import { RelatedProductPicker } from '@/components/products/related-product-picker';
import { VariantBatchControls } from '@/components/products/variant-batch-controls';
import { VariantSizePicker } from '@/components/products/variant-size-picker';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import {
  catalogCreationBody,
  loadSkuSuggestions,
  needsCatalogCreationRetry,
} from '@/lib/catalog/catalog-creation-request';
import type { ProductFormData } from '@/lib/catalog/catalog-data';
import {
  describeDraftImages,
  draftImageUrl,
  draftPath,
  snapshotText,
  type DraftCreationAction,
  type DraftCreationAttempt,
  type DraftSnapshot,
  type ProductDraftEditor,
} from '@/lib/catalog/product-form-draft';
import type { ProductDuplicate } from '@/lib/catalog/product-duplicate';
import {
  attributeValueFromText,
  attributeValueText,
  isGiftAttribute,
  productAttributeApplies,
  resolveLegacyAttribute,
  type AttributeDefinition,
  type FormTypedAttribute,
  type ProductTypedAttribute,
} from '@/lib/catalog/catalog-attribute-model';
import type {
  ProductKind,
  ProductPurchaseMode,
  ProductSizeMode,
  ProductStatus,
  VariantInventoryMode,
} from '@/lib/catalog/catalog-model';
import {
  previewProductAttributes,
  type ProductAttributePreview,
  type QuickAttributeVersion,
} from '@/lib/catalog/product-attribute-preview';
import { MAX_PRODUCT_TEXT_ATTRIBUTES } from '@/lib/catalog/product-attributes';
import {
  localProductImage,
  moveProductImage,
  PRODUCT_IMAGE_LIMIT,
  supplierProductImagePath,
  type DraftProductImage,
} from '@/lib/catalog/product-image-selection';
import { useProductImageUploads } from './use-product-image-uploads';
import {
  INVALID_PRODUCT_SLUG,
  isValidProductSlug,
  loadProductIdentity,
  productIdentityKey,
  PRODUCT_SLUG_CONFLICT,
  PRODUCT_SOURCE_CONFLICT,
  type ProductIdentityRequest,
  type ProductIdentityResult,
} from '@/lib/catalog/product-identity';
import {
  orderProductTemplateDefinitions,
  productTemplateDefaults,
  selectProductTemplate,
  type ProductFormTemplate,
} from '@/lib/catalog/product-form-templates';
import {
  previewProductPaste,
  PRODUCT_KIND_OPTIONS,
  PRODUCT_PLATING_OPTIONS,
  type ProductPasteFields,
  type ProductPastePlan,
  type ProductPasteVariant,
} from '@/lib/catalog/product-paste-preview';
import { formatAdminInteger, toAsciiDigits, toPersianDigits } from '@/lib/presentation/formatters';
import type { AdminWarehouse } from '@/lib/inventory/inventory-model';
import type { AdminSupplierImportDraft } from '@/lib/supplier-imports/supplier-imports-model';
import {
  giftCodesForSave,
  giftValueCodes,
  productGiftFields,
  type ProductGiftOptions,
} from '@/lib/catalog/product-gift-options';

import {
  displayVariantNumber,
  parseVariantNumbers,
  unusedVariantSizes,
  variantPriceError,
  type VariantNumericErrors,
  type VariantNumericText,
} from '@/lib/catalog/variant-batch';

type DraftVariantErrors = VariantNumericErrors & {
  sku?: string;
  size?: string;
  components?: string;
  stockQuantity?: string;
  stockWarehouse?: string;
};

export type ProductFormProps = Readonly<{
  data: ProductFormData;
  mode: 'create' | 'edit';
  duplicate?: ProductDuplicate;
  importDraft?: AdminSupplierImportDraft | null;
  attributeDefinitions?: readonly AttributeDefinition[];
  initialTypedAttributes?: readonly ProductTypedAttribute[];
  attributesFailed?: boolean;
  giftOptions?: ProductGiftOptions | null;
  initialStockWarehouses?: readonly AdminWarehouse[] | null;
  templates?: readonly ProductFormTemplate[];
  templatesFailed?: boolean;
  carriedTemplate?: string;
  draftEditor?: ProductDraftEditor;
  allowStorefrontPreview?: boolean;
  productSourcing?: Awaited<ReturnType<typeof loadProductSourcing>>;
  canEditSourcing?: boolean;
}>;

type PendingTemplateChange = {
  selection: string;
  memberships: string[];
  preferred: string;
  origin: 'template' | 'category';
  preview: TemplatePreview;
};

export type EditableProductAttribute = Readonly<{
  id: string;
  key: string;
  value: string;
}>;

export type EditableProductVariant = Readonly<
  ProductPasteVariant & {
    components: readonly Readonly<{ variantId: string; quantity: string }>[];
    stockWarehouseId?: string;
    stockQuantity?: string;
    active?: boolean;
  }
>;

function createAttributeId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `attribute-${Date.now()}-${Math.random()}`;
}

function createVariant(
  importDraft?: AdminSupplierImportDraft | null,
  id?: string,
): EditableProductVariant {
  return {
    id: id ?? globalThis.crypto?.randomUUID?.() ?? `variant-${Date.now()}-${Math.random()}`,
    sku: '',
    name: '',
    sizeId: 'none',
    weightGrams: importDraft?.weightGrams === null ? '' : String(importDraft?.weightGrams ?? ''),
    lengthMm: '',
    salePriceToman: '',
    compareAtPriceToman: '',
    inventoryMode: 'OWN',
    components: [],
  };
}

function importedProductSlug(draft: AdminSupplierImportDraft): string {
  return `${draft.source.supplierCode}-${draft.sourceProductKey}`
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function optionalText(formData: FormData, name: string): string | undefined {
  const value = String(formData.get(name) ?? '').trim();
  return value || undefined;
}

function wordCount(value: string): number {
  return value.trim() ? value.trim().split(/\s+/u).length : 0;
}

function templateValueLabel(definition: AttributeDefinition, value: string): string {
  if (definition.kind === 'SELECT' || definition.kind === 'MULTI_SELECT') {
    return value
      .split('، ')
      .map((code) => definition.options.find((item) => item.code === code)?.label ?? code)
      .join('، ');
  }
  return definition.kind === 'NUMBER' || definition.kind === 'RANGE'
    ? toPersianDigits(value)
    : value;
}

function apiError(payload: unknown): string {
  if (typeof payload === 'object' && payload !== null) {
    const value = payload as Record<string, unknown>;
    if (typeof value.message === 'string') return value.message;
    if (Array.isArray(value.message)) return value.message.join('، ');
    const nested = value.error as Record<string, unknown> | undefined;
    if (typeof nested?.message === 'string') return nested.message;
  }
  return 'ذخیره محصول انجام نشد. اطلاعات را بررسی و دوباره تلاش کنید.';
}

export function ProductForm({
  data,
  mode,
  duplicate,
  importDraft = null,
  attributeDefinitions = [],
  initialTypedAttributes = [],
  attributesFailed = false,
  giftOptions,
  initialStockWarehouses,
  templates,
  templatesFailed = false,
  carriedTemplate,
  draftEditor,
  allowStorefrontPreview = false,
  productSourcing,
  canEditSourcing = false,
}: ProductFormProps) {
  const router = useRouter();
  const initialVariantId = useId();
  const product = data.product;
  const savedForm = draftEditor?.initial?.payload;
  const savedSettings = savedForm?.settings;
  const [editedSourcing, setEditedSourcing] = useState(savedSettings?.sourcing);
  const importedSupplier = importDraft?.source.supplierId;
  const sourcing: ProductSourcingInput = editedSourcing ?? {
    supplierIds: importedSupplier
      ? [importedSupplier]
      : (productSourcing?.links.map(({ supplierId }) => supplierId) ?? []),
    preferredSupplierId:
      importedSupplier ??
      productSourcing?.links.find(({ preferred }) => preferred)?.supplierId ??
      null,
    preparationDays:
      productSourcing?.preparationDays == null ? '' : String(productSourcing.preparationDays),
  };
  const activeCategories = new Map(
    data.categories.filter(({ active }) => active).map((category) => [category.id, category]),
  );
  const availableTemplates = (templates ?? []).filter(
    (template) =>
      template.isActive &&
      (!template.categoryId || activeCategories.has(template.categoryId)) &&
      (!template.sizeGroupId ||
        data.sizeGroups.some(({ id, active }) => active && id === template.sizeGroupId)),
  );
  const carried = importDraft
    ? undefined
    : availableTemplates.find(({ id }) => id === carriedTemplate);
  const templateUnavailable =
    !importDraft && Boolean(carriedTemplate && carriedTemplate !== 'raw' && !carried);
  const importedCategory =
    importDraft?.catalogCategoryId && activeCategories.has(importDraft.catalogCategoryId)
      ? importDraft.catalogCategoryId
      : undefined;
  const initialTemplateChoice = duplicate
    ? 'raw'
    : (carried?.id ?? (carriedTemplate && !importDraft ? 'raw' : 'auto'));
  const initialCategory = importedCategory ?? (carried ? carried.categoryId : undefined);
  const initialTemplate =
    mode === 'create' && (!importDraft || initialCategory)
      ? selectProductTemplate(
          availableTemplates,
          initialTemplateChoice,
          initialCategory ? [initialCategory] : [],
          initialCategory ?? 'auto',
          activeCategories,
        )
      : undefined;
  const [templateSelection, setTemplateSelection] = useState(
    savedSettings?.templateSelection ?? initialTemplateChoice,
  );
  const [appliedTemplateId, setAppliedTemplateId] = useState(
    savedSettings ? savedSettings.appliedTemplateId || undefined : initialTemplate?.id,
  );
  const [templateChange, setTemplateChange] = useState<PendingTemplateChange | null>(null);
  const [platingEdited, setPlatingEdited] = useState(
    savedSettings?.platingEdited ?? Boolean(duplicate),
  );
  const [sizeEdited, setSizeEdited] = useState(savedSettings?.sizeEdited ?? Boolean(duplicate));
  const [referencesReviewed, setReferencesReviewed] = useState(
    savedSettings?.referencesReviewed ?? false,
  );
  const [draftStatus, setDraftStatus] = useState(savedSettings?.status ?? 'DRAFT');
  const [relatedIds, setRelatedIds] = useState(
    savedSettings?.relatedIds ?? data.relatedProductIds ?? [],
  );
  const sourceComplements = duplicate
    ? (data.complementProductIds ?? []).filter((id) =>
        data.products?.some((candidate) => candidate.id === id && id !== duplicate.sourceId),
      )
    : [];
  const [complementIds, setComplementIds] = useState<readonly string[]>(
    savedSettings?.complementIds ?? (duplicate ? [] : (data.complementProductIds ?? [])),
  );
  const [platingTypes, setPlatingTypes] = useState<readonly string[]>(
    savedSettings?.platingTypes ?? product?.platingTypes ?? duplicate?.platingTypes ?? [],
  );
  const activeTemplate = availableTemplates.find(({ id }) => id === appliedTemplateId);
  const activeWarehouses = duplicate
    ? []
    : (initialStockWarehouses?.filter(({ isActive }) => isActive) ?? []);
  const defaultWarehouse = activeWarehouses.find(({ isDefault }) => isDefault);
  const selectedStockWarehouse = (id?: string) =>
    id ? activeWarehouses.find((warehouse) => warehouse.id === id) : defaultWarehouse;
  const [mainFields, setMainFields] = useState<ProductPasteFields>(
    () =>
      savedForm?.main ??
      duplicate?.fields ?? {
        kind: product?.kind ?? '',
        name: product?.name ?? importDraft?.title ?? '',
        slug: product?.slug ?? (importDraft ? importedProductSlug(importDraft) : ''),
        shortDescription: product?.shortDescription ?? '',
        description: product?.description ?? importDraft?.description ?? '',
        salePriceToman: String(product?.salePriceToman ?? ''),
        compareAtPriceToman: String(product?.compareAtPriceToman ?? ''),
        brandId: product?.brand?.id ?? 'none',
        countryId: product?.country?.id ?? 'none',
        defaultPlatingType:
          product?.defaultPlatingType ?? initialTemplate?.defaultPlatingType ?? 'none',
      },
  );
  function setMainField(key: keyof ProductPasteFields, value: string) {
    if (key === 'defaultPlatingType') setPlatingEdited(true);
    if (key === 'slug') setSlugError('');
    if (duplicate && (key === 'brandId' || key === 'countryId')) setReferencesReviewed(false);
    setMainFields((current) => ({ ...current, [key]: value }));
  }
  const [assignedCategoryIds, setAssignedCategoryIds] = useState(() =>
    savedSettings
      ? [...savedSettings.categoryIds]
      : data.categories
          .filter(
            (category) =>
              product?.categories.some(({ id }) => id === category.id) ||
              duplicate?.categoryIds.includes(category.id) ||
              (mode === 'create' && initialCategory === category.id),
          )
          .map(({ id }) => id),
  );
  const [preferredCategoryId, setPreferredCategoryId] = useState(
    savedSettings?.preferredCategoryId ??
      product?.primaryCategoryId ??
      duplicate?.primaryCategoryId ??
      'auto',
  );
  const primaryCategoryId = assignedCategoryIds.includes(preferredCategoryId)
    ? preferredCategoryId
    : 'auto';
  const [purchaseMode, setPurchaseMode] = useState<ProductPurchaseMode>(
    savedSettings?.purchaseMode ?? product?.purchaseMode ?? duplicate?.purchaseMode ?? 'SIMPLE',
  );
  const [sizeMode, setSizeMode] = useState<ProductSizeMode>(
    savedSettings?.sizeMode ??
      product?.sizeMode ??
      duplicate?.sizeMode ??
      (initialTemplate?.sizeGroupId ? 'SIZED' : 'NONE'),
  );
  const storedTyped = new Map(initialTypedAttributes.map((item) => [item.definition.code, item]));
  const [typedOverrides, setTypedInputs] = useState<Record<string, TypedFieldInput>>(
    () => savedForm?.typed ?? duplicate?.typedInputs ?? {},
  );
  const [giftOverrides, setGiftInputs] = useState<Record<string, readonly string[]>>(
    () => savedForm?.gift ?? duplicate?.giftInputs ?? {},
  );
  const [quickVersions, setQuickVersions] = useState<ReadonlyMap<string, QuickAttributeVersion>>(
    () => new Map(),
  );
  const [typedErrors, setTypedErrors] = useState<Record<string, string>>({});
  const [categoryChange, setCategoryChange] = useState<{
    memberships: string[];
    affected: AttributeDefinition[];
  } | null>(null);
  const [acknowledged, setAcknowledged] = useState<string[]>([]);
  const [sizeGroupId, setSizeGroupId] = useState(
    savedSettings?.sizeGroupId ??
      product?.sizeGroup?.id ??
      duplicate?.sizeGroupId ??
      initialTemplate?.sizeGroupId ??
      'none',
  );
  const [initialAttributes] = useState<EditableProductAttribute[]>(() =>
    savedForm
      ? savedForm.attributes
      : duplicate
        ? duplicate.attributes
        : product
          ? product.attributes.map((attribute) => ({
              id: attribute.id,
              key: attribute.key,
              value: attribute.value,
            }))
          : (importDraft?.attributes ?? []).map((attribute) => ({
              id: createAttributeId(),
              key: attribute.key,
              value: attribute.value,
            })),
  );
  const [attributes, setAttributes] = useState(initialAttributes);
  const [legacyOpen, setLegacyOpen] = useState(initialAttributes.length > 0);
  const definitionApplies = (definition: AttributeDefinition, memberships: readonly string[]) =>
    productAttributeApplies(definition, memberships, activeCategories);
  const applicableDefinitions = attributeDefinitions.filter((definition) =>
    definitionApplies(definition, assignedCategoryIds),
  );
  const applicableManualDefinitions = applicableDefinitions.filter(
    ({ code, source }) => !isGiftAttribute(code) && source === 'MANUAL',
  );
  const displayedDefinitions = applicableDefinitions.filter(
    (definition) =>
      !isGiftAttribute(definition.code) &&
      (definition.source !== 'VARIANT_SIZE' || sizeMode === 'SIZED'),
  );
  const useTemplateLayout =
    mode === 'create' &&
    templates !== undefined &&
    (activeTemplate !== undefined || templateSelection === 'raw');
  const templateDefinitions = useTemplateLayout
    ? orderProductTemplateDefinitions(displayedDefinitions, activeTemplate)
    : displayedDefinitions;
  const giftFields = productGiftFields(
    giftOptions,
    applicableDefinitions,
    assignedCategoryIds,
    activeCategories,
  );
  const defaults = productTemplateDefaults(
    activeTemplate,
    applicableDefinitions,
    giftFields,
    attributes,
  );
  const typedInputs: Record<string, TypedFieldInput> = { ...defaults.typed, ...typedOverrides };
  const giftInputs = { ...defaults.gift, ...giftOverrides };
  const storedGift = (code: string) => giftValueCodes(storedTyped.get(code)?.value);
  const giftSelection = (code: string) => giftInputs[code] ?? storedGift(code);
  const giftSelections = Object.fromEntries(
    giftFields.map(({ definition }) => [definition.code, giftSelection(definition.code)]),
  );

  function applyTemplateChange(change: PendingTemplateChange, replacements: ReadonlySet<string>) {
    const next = change.preview.template;
    setTemplateSelection(change.selection);
    setAppliedTemplateId(next?.id);
    setAssignedCategoryIds(change.memberships);
    setPreferredCategoryId(change.preferred);
    if (activeTemplate?.id !== next?.id) {
      if (!platingEdited || replacements.has('plating')) {
        setMainFields((current) => ({
          ...current,
          defaultPlatingType: next?.defaultPlatingType ?? 'none',
        }));
        setPlatingEdited(false);
      }
      const currentSizes = variants.some(({ sizeId }) => sizeId !== 'none');
      if ((!sizeEdited && !currentSizes) || replacements.has('size')) {
        const group = next?.sizeGroupId ?? 'none';
        const nextMode = group === 'none' ? 'NONE' : 'SIZED';
        if (group !== sizeGroupId || nextMode !== sizeMode) {
          setSizeMode(nextMode);
          setSizeGroupId(group);
          setVariants((current) => current.map((row) => ({ ...row, sizeId: 'none' })));
        }
        setSizeEdited(false);
      }
    }
    if (replacements.size) {
      setTypedInputs((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([code]) => !replacements.has(`typed-${code}`)),
        ),
      );
      setGiftInputs((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([code]) => !replacements.has(`gift-${code}`)),
        ),
      );
      for (const { key } of change.preview.conflicts) {
        if (replacements.has(key) && /^(typed|gift)-/u.test(key))
          clearQuickVersion(key.slice(key.indexOf('-') + 1));
      }
    }
    setTemplateChange(null);
  }

  function previewTemplateChange(
    choice: string,
    memberships: string[],
    preferred: string,
    origin: PendingTemplateChange['origin'],
    outOfScope: readonly AttributeDefinition[] = [],
  ) {
    const explicit = availableTemplates.find(({ id }) => id === choice);
    const selection =
      explicit?.categoryId &&
      (!memberships.includes(explicit.categoryId) ||
        (preferred !== 'auto' && preferred !== explicit.categoryId))
        ? 'auto'
        : choice;
    const template =
      importDraft && selection === 'auto' && memberships.length === 0
        ? undefined
        : selectProductTemplate(
            availableTemplates,
            selection,
            memberships,
            preferred,
            activeCategories,
          );
    const nextDefinitions = attributeDefinitions.filter((definition) =>
      definitionApplies(definition, memberships),
    );
    const nextGiftFields = productGiftFields(
      giftOptions,
      nextDefinitions,
      memberships,
      activeCategories,
    );
    const next = productTemplateDefaults(template, nextDefinitions, nextGiftFields, attributes);
    const conflicts: TemplateConflict[] = [];
    const freshDefaults: string[] = [];
    const compare = (
      key: string,
      label: string,
      touched: boolean,
      previous: string,
      proposed: string,
      different = previous !== proposed,
    ) => {
      if (!different) return;
      if (touched)
        conflicts.push({
          key,
          label,
          previous: previous || 'بدون مقدار',
          next: proposed || 'بدون مقدار',
        });
      else freshDefaults.push(label);
    };
    if (activeTemplate?.id !== template?.id) {
      const platingLabel = (value: string) =>
        PRODUCT_PLATING_OPTIONS.find((option) => option.value === value)?.label ?? value;
      compare(
        'plating',
        'آبکاری پیش‌فرض',
        platingEdited,
        platingLabel(mainFields.defaultPlatingType),
        platingLabel(template?.defaultPlatingType ?? 'none'),
      );
      const groupLabel = (id: string, sized: boolean) =>
        sized
          ? (data.sizeGroups.find((group) => group.id === id)?.name ?? 'سایزبندی')
          : 'بدون سایزبندی';
      compare(
        'size',
        'گروه سایز',
        sizeEdited || variants.some(({ sizeId }) => sizeId !== 'none'),
        groupLabel(sizeGroupId, sizeMode === 'SIZED'),
        groupLabel(template?.sizeGroupId ?? 'none', Boolean(template?.sizeGroupId)),
        sizeGroupId !== (template?.sizeGroupId ?? 'none') ||
          (sizeMode === 'SIZED') !== Boolean(template?.sizeGroupId),
      );
      for (const definition of nextDefinitions) {
        const { code, label } = definition;
        if (next.typed[code]) {
          const previous = typedInputs[code]?.text ?? '';
          const proposed = next.typed[code].text;
          compare(
            `typed-${code}`,
            label,
            Object.hasOwn(typedOverrides, code),
            templateValueLabel(definition, previous),
            templateValueLabel(definition, proposed),
            previous !== proposed,
          );
        }
        if (next.gift[code]) {
          const names = (codes: readonly string[]) =>
            codes
              .map((code) => definition.options.find((item) => item.code === code)?.label ?? code)
              .sort()
              .join('، ');
          compare(
            `gift-${code}`,
            label,
            Object.hasOwn(giftOverrides, code),
            names(giftSelection(code)),
            names(next.gift[code]),
          );
        }
      }
    }
    const outside = outOfScope.map((definition) => {
      const { code, label } = definition;
      const input = isGiftAttribute(code)
        ? giftOverrides[code]?.join('، ')
        : typedOverrides[code]?.text;
      return input ? `${label} («${templateValueLabel(definition, input)}»)` : label;
    });
    const categoryLabel =
      activeCategories.get(preferred)?.name ??
      (template?.categoryId ? activeCategories.get(template.categoryId)?.name : undefined);
    const change = {
      selection,
      memberships,
      preferred,
      origin,
      preview: { template, categoryLabel, outside, conflicts, defaults: freshDefaults },
    };
    if (origin === 'template' || conflicts.length || outside.length) setTemplateChange(change);
    else applyTemplateChange(change, new Set());
  }

  function chooseTemplate(selection: string) {
    if (templateSelection === selection) return;
    const categoryId = availableTemplates.find(({ id }) => id === selection)?.categoryId;
    const memberships =
      categoryId && !assignedCategoryIds.includes(categoryId)
        ? [...assignedCategoryIds, categoryId]
        : assignedCategoryIds;
    previewTemplateChange(selection, memberships, categoryId ?? preferredCategoryId, 'template');
  }

  function applyCategorySelection(memberships: string[]) {
    setAssignedCategoryIds(memberships);
    if (!memberships.includes(preferredCategoryId)) setPreferredCategoryId('auto');
  }

  function previewCategorySelection(categoryId: string, checked: boolean) {
    const memberships = checked
      ? [...assignedCategoryIds, categoryId]
      : assignedCategoryIds.filter((id) => id !== categoryId);
    const nextDefinitions = attributeDefinitions.filter((definition) =>
      definitionApplies(definition, memberships),
    );
    const nextGiftFields = productGiftFields(
      giftOptions,
      nextDefinitions,
      memberships,
      activeCategories,
    );
    const affected = applicableDefinitions.filter((definition) => {
      const input =
        mode === 'create' ? typedOverrides[definition.code] : typedInputs[definition.code];
      if (isGiftAttribute(definition.code)) {
        const selected =
          mode === 'create'
            ? (giftOverrides[definition.code] ?? [])
            : giftSelection(definition.code);
        if (!selected.length) return false;
        if (!nextDefinitions.includes(definition)) return true;
        const previous = giftFields.find((field) => field.definition.code === definition.code);
        const next = new Set(
          nextGiftFields
            .find((field) => field.definition.code === definition.code)
            ?.choices.map(({ code }) => code),
        );
        return (
          previous?.choices.some(({ code }) => selected.includes(code) && !next.has(code)) ?? false
        );
      }
      return (
        !definitionApplies(definition, memberships) &&
        (Boolean(input?.text.trim()) || storedTyped.get(definition.code)?.value != null)
      );
    });
    if (mode === 'create' && templates !== undefined) {
      previewTemplateChange(
        templateSelection,
        memberships,
        memberships.includes(preferredCategoryId) ? preferredCategoryId : 'auto',
        'category',
        affected,
      );
    } else if (affected.length) setCategoryChange({ memberships, affected });
    else applyCategorySelection(memberships);
  }

  function confirmCategorySelection() {
    if (!categoryChange) return;
    applyCategorySelection(categoryChange.memberships);
    setAcknowledged((current) => [
      ...new Set([...current, ...categoryChange.affected.map(({ code }) => code)]),
    ]);
    setCategoryChange(null);
  }

  function clearQuickVersion(code: string) {
    setQuickVersions((current) => {
      if (!current.has(code)) return current;
      const next = new Map(current);
      next.delete(code);
      return next;
    });
  }

  function setTypedInput(code: string, input: TypedFieldInput) {
    clearQuickVersion(code);
    setTypedInputs((current) => ({ ...current, [code]: input }));
    setTypedErrors((current) => ({ ...current, [code]: '' }));
  }

  const [seo, setSeo] = useState(() =>
    savedForm
      ? { ...savedForm.seo, ogMedia: draftEditor?.initial?.seoImage ?? null }
      : createSeoEditorValue(duplicate ?? product),
  );

  const [variants, setVariants] = useState<EditableProductVariant[]>(() =>
    savedForm?.variants.length
      ? savedForm.variants
      : duplicate?.variants.length
        ? duplicate.variants
        : [createVariant(importDraft, `initial-${initialVariantId}`)],
  );
  const [selectedVariants, setSelectedVariants] = useState<readonly string[]>([]);
  const [variantErrors, setVariantErrors] = useState<Record<string, DraftVariantErrors>>({});
  const [removedVariant, setRemovedVariant] = useState<string | null>(null);
  const [sizeChange, setSizeChange] = useState<{ mode: ProductSizeMode; group: string } | null>(
    null,
  );
  const defaultPrices = {
    salePriceToman: mainFields.salePriceToman,
    compareAtPriceToman: mainFields.compareAtPriceToman,
  };
  const [appliedCalculatorPrice, setAppliedCalculatorPrice] = useState<number>();
  const [confirmedPriceReview, setConfirmedPriceReview] = useState('');
  const storedSingle =
    mode === 'edit' && product?.variants.length === 1 ? product.variants[0] : undefined;
  const { values: formPrice, errors: formPriceErrors } = parseVariantNumbers(defaultPrices);
  const proposedSalePrice = formPrice.salePriceToman ?? null;
  const proposedComparePrice = formPrice.compareAtPriceToman ?? null;
  const saleChanged = Boolean(product && proposedSalePrice !== product.salePriceToman);
  const compareChanged = Boolean(product && proposedComparePrice !== product.compareAtPriceToman);
  const synchronizeSale = Boolean(
    storedSingle &&
    appliedCalculatorPrice !== undefined &&
    appliedCalculatorPrice === proposedSalePrice &&
    storedSingle.salePriceToman != null &&
    storedSingle.salePriceToman !== proposedSalePrice,
  );
  const reviewPrices = Boolean(
    mode === 'edit' &&
    product &&
    !Object.keys(formPriceErrors).length &&
    (saleChanged || compareChanged || synchronizeSale),
  );
  const priceReviewKey = JSON.stringify([
    proposedSalePrice,
    proposedComparePrice,
    synchronizeSale,
    product?.salePriceToman,
    product?.compareAtPriceToman,
    storedSingle?.id,
    storedSingle?.updatedAt,
  ]);
  const priceSources = (mode === 'create' ? variants : (product?.variants ?? [])).map(
    (variant, index) => ({
      id: variant.id,
      label: [`تنوع ${toPersianDigits(index + 1)}`, variant.name?.trim() || variant.sku.trim()]
        .filter(Boolean)
        .join(' · '),
      weight: String(variant.weightGrams ?? ''),
    }),
  );

  function applyCalculatedPrice(amount: number) {
    setMainField('salePriceToman', String(amount));
    setAppliedCalculatorPrice(amount);
    setConfirmedPriceReview('');
    if (mode === 'create' && variants.length === 1) {
      setVariants((current) => current.map((variant) => ({ ...variant, salePriceToman: '' })));
    }
  }

  const effectivePrices = (item: EditableProductVariant) => ({
    salePriceToman: item.salePriceToman || defaultPrices.salePriceToman,
    compareAtPriceToman: item.compareAtPriceToman || defaultPrices.compareAtPriceToman,
  });
  const describePrices = (prices: typeof defaultPrices) =>
    `فروش ${displayVariantNumber('salePriceToman', prices.salePriceToman)}، قبل از تخفیف ${displayVariantNumber('compareAtPriceToman', prices.compareAtPriceToman)}`;
  const upcomingSizes = unusedVariantSizes(data.sizes, sizeGroupId, variants);
  const removalSurvivor =
    removedVariant && variants.length === 2
      ? variants.find(({ id }) => id !== removedVariant)
      : undefined;

  function priceConflict(item: EditableProductVariant) {
    const current = parseVariantNumbers(defaultPrices).values;
    const variant = parseVariantNumbers(effectivePrices(item)).values;
    return (
      current.salePriceToman !== variant.salePriceToman ||
      current.compareAtPriceToman !== variant.compareAtPriceToman
    );
  }

  function consolidatePrices(item: EditableProductVariant, retainVariantPrice: boolean) {
    if (retainVariantPrice) setMainFields((current) => ({ ...current, ...effectivePrices(item) }));
    setVariants((current) =>
      current.map((row) =>
        row.id === item.id ? { ...row, salePriceToman: '', compareAtPriceToman: '' } : row,
      ),
    );
  }

  function addDraftVariants(sizeIds: readonly string[], manual = false) {
    const selected = manual
      ? ['none']
      : upcomingSizes.filter(({ id }) => sizeIds.includes(id)).map(({ id }) => id);
    if (!selected.length) return;
    setVariants((current) => {
      const available = manual
        ? selected
        : selected.filter((sizeId) => !current.some((row) => row.sizeId === sizeId));
      if (!available.length) return current;
      const first = current[0];
      const canUseFirst = !manual && current.length === 1 && first.sizeId === 'none';
      const next = canUseFirst ? [{ ...first, sizeId: available[0] }] : [...current];
      const added = available.slice(canUseFirst ? 1 : 0);
      if (current.length === 1 && added.length) next[0] = { ...next[0], ...effectivePrices(first) };
      return [...next, ...added.map((sizeId) => ({ ...createVariant(), sizeId }))];
    });
  }

  function removeDraftVariant(id: string, retainVariantPrice?: boolean) {
    const survivor =
      variants.length === 2 ? variants.find((variant) => variant.id !== id) : undefined;
    if (survivor && retainVariantPrice) {
      setMainFields((current) => ({ ...current, ...effectivePrices(survivor) }));
    }
    setVariants((current) =>
      current
        .filter((row) => row.id !== id)
        .map((row) => ({
          ...row,
          ...(survivor ? { salePriceToman: '', compareAtPriceToman: '' } : {}),
          components: row.components.filter((component) => component.variantId !== id),
        })),
    );
    setSelectedVariants((current) => current.filter((item) => item !== id));
    setRemovedVariant(null);
  }

  function chooseSizeConfiguration(
    next: { mode: ProductSizeMode; group: string },
    confirmed = false,
  ) {
    if (next.mode === sizeMode && next.group === sizeGroupId) return;
    if (!confirmed && variants.some(({ sizeId }) => sizeId !== 'none')) {
      setSizeChange(next);
      return;
    }
    setSizeMode(next.mode);
    setSizeGroupId(next.group);
    setSizeEdited(true);
    setVariants((current) => current.map((row) => ({ ...row, sizeId: 'none' })));
    setSizeChange(null);
  }

  function applyDraftVariantBatch(ids: readonly string[], values: VariantNumericText) {
    if (
      variants.length === 1 &&
      ids.includes(variants[0].id) &&
      (values.salePriceToman !== undefined || values.compareAtPriceToman !== undefined)
    ) {
      setMainFields((current) => ({
        ...current,
        salePriceToman: values.salePriceToman ?? current.salePriceToman,
        compareAtPriceToman: values.compareAtPriceToman ?? current.compareAtPriceToman,
      }));
      setVariants((current) =>
        current.map((row) => ({
          ...row,
          ...values,
          salePriceToman: values.salePriceToman === undefined ? row.salePriceToman : '',
          compareAtPriceToman:
            values.compareAtPriceToman === undefined ? row.compareAtPriceToman : '',
        })),
      );
    } else {
      setVariants((current) =>
        current.map((row) => (ids.includes(row.id) ? { ...row, ...values } : row)),
      );
    }
    setVariantErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([id]) => !ids.includes(id))),
    );
  }

  const [images, setImages] = useState<readonly DraftProductImage[]>(() => {
    if (draftEditor?.initial) {
      const { images: manifest, files } = draftEditor.initial;
      return manifest.map((entry) => {
        const { id, altText, uploadId, sourceIndex, sourceImageUrl } = entry;
        const local = files.find((item) => item.id === id);
        if (local) return { id, kind: 'local', file: local.file, altText };
        if (uploadId)
          return {
            id,
            kind: 'saved',
            entry,
            url: draftImageUrl(draftEditor.id, uploadId),
            altText,
          };
        const url = sourceIndex === undefined ? undefined : importDraft?.imageUrls[sourceIndex];
        if (
          url &&
          importDraft &&
          sourceIndex !== undefined &&
          (sourceImageUrl === undefined || sourceImageUrl === url)
        ) {
          return {
            id,
            kind: 'supplier',
            url,
            draftId: importDraft.id,
            index: sourceIndex,
            altText,
          };
        }
        return { id, kind: 'saved', entry, altText };
      });
    }
    return importDraft
      ? importDraft.imageUrls.slice(0, PRODUCT_IMAGE_LIMIT).map((url, index) => ({
          id: `supplier-${index}`,
          kind: 'supplier',
          url,
          draftId: importDraft.id,
          index,
        }))
      : [];
  });
  const imageUploads = useProductImageUploads(
    undefined,
    draftEditor?.id,
    draftEditor?.initial?.images,
  );
  const uploadingImage = Object.values(imageUploads.statuses).some(
    ({ state }) => state === 'uploading',
  );
  const [skuSuggestions, setSkuSuggestions] = useState<Record<string, string>>({});
  const [suggestingSku, setSuggestingSku] = useState(false);
  const [skuPreviewError, setSkuPreviewError] = useState('');
  const createAttempt = useRef<DraftCreationAttempt | null>(draftEditor?.attempt ?? null);
  const creationSucceeded = useRef(false);
  const saveInProgress = useRef(false);
  const saveDraftButton = useRef<HTMLButtonElement>(null);
  const creationPreview = useRef<HTMLDetailsElement>(null);
  const previewSummary = useRef<HTMLElement>(null);
  const creationError = useRef<HTMLDivElement>(null);
  const showCreationActions = mode === 'create' && !duplicate;
  const [retryCreation, setRetryCreation] = useState(Boolean(draftEditor?.attempt));
  const [pending, setPending] = useState(false);
  const [submittingAction, setSubmittingAction] = useState<DraftCreationAction>();
  const [publicationReview, setPublicationReview] = useState<{
    key: string;
    quality: PublicationQuality;
    action?: DraftCreationAction;
  }>();
  const [publicationPending, setPublicationPending] = useState(false);
  const publicationApproval = useRef<string>(null);
  const publicationRegion = useRef<HTMLDivElement>(null);
  const saveDisabled = pending || publicationPending || uploadingImage || retryCreation;
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (showCreationActions && error) creationError.current?.focus();
  }, [showCreationActions, error]);
  const [slugError, setSlugError] = useState('');
  const [identityReview, setIdentityReview] = useState<{
    key: string;
    result: ProductIdentityResult | null;
    action?: DraftCreationAction;
  }>();
  const identityApproval = useRef<string>(null);
  const identityReviewRegion = useRef<HTMLDivElement>(null);
  function getPublicationPreview(): PublicationPreview {
    const typedAttributes: PublicationPreview['typedAttributes'] = [];
    for (const { code, version, ...definition } of applicableManualDefinitions) {
      const input = typedInputs[code];
      if (!input?.text.trim()) continue;
      try {
        typedAttributes.push({
          code,
          definitionVersion: version,
          expectedRevision: 0,
          ...(input.legacyValue
            ? { legacyValue: input.legacyValue }
            : { value: attributeValueFromText(input.text, definition) }),
        });
      } catch {
        // A value that cannot be parsed leaves the corresponding requirement incomplete.
      }
    }
    for (const field of giftFields) {
      const { code, version, kind } = field.definition;
      const selected = giftCodesForSave(field, giftInputs[code] ?? [], []);
      if (!selected.length) continue;
      typedAttributes.push({
        code,
        definitionVersion: version,
        expectedRevision: 0,
        value: kind === 'SELECT' ? { optionCode: selected[0] } : { optionCodes: selected },
      });
    }
    const parsedPrice = parseVariantNumbers(defaultPrices).values;
    const single = variants.length === 1 ? parseVariantNumbers(variants[0]!).values : undefined;
    const primaryImage = images[0];
    const canUsePrimary =
      primaryImage &&
      imageUploads.statuses[primaryImage.id]?.state !== 'failed' &&
      (primaryImage.kind !== 'saved' || Boolean(primaryImage.entry.uploadId));
    return {
      name: mainFields.name.trim(),
      slug: mainFields.slug.trim(),
      kind: (mainFields.kind || undefined) as ProductKind | undefined,
      sizeMode,
      purchaseMode,
      categoryIds: assignedCategoryIds,
      primaryCategoryId: primaryCategoryId === 'auto' ? undefined : primaryCategoryId,
      supplierImportDraftId: importDraft?.id,
      salePriceToman: parsedPrice.salePriceToman ?? single?.salePriceToman,
      compareAtPriceToman: parsedPrice.compareAtPriceToman ?? single?.compareAtPriceToman,
      primaryImageCount: canUsePrimary ? 1 : 0,
      variants: variants.map((variant) => {
        const values = parseVariantNumbers(variant).values;
        const stockQuantity = parseInitialStockQuantity(variant.stockQuantity ?? '') ?? undefined;
        return {
          ...values,
          id: variant.id,
          sku: variant.sku.trim(),
          active: variant.active ?? true,
          inventoryMode: variant.inventoryMode,
          sizeId: variant.sizeId === 'none' ? undefined : variant.sizeId,
          stockWarehouseId: variant.stockWarehouseId || defaultWarehouse?.id,
          stockQuantity,
          components: variant.components.flatMap(({ variantId, quantity }) => {
            const count = Number(toAsciiDigits(quantity));
            return Number.isSafeInteger(count) && count > 0 && count <= 2_147_483_647
              ? [{ variantId, quantity: count }]
              : [];
          }),
        };
      }),
      typedAttributes,
    };
  }
  const publicationPreview =
    showCreationActions && publicationReview ? getPublicationPreview() : undefined;
  const currentPublication =
    publicationReview &&
    publicationPreview &&
    publicationReview.key === JSON.stringify(publicationPreview)
      ? publicationReview
      : undefined;

  async function reviewPublication(action?: DraftCreationAction) {
    if (saveInProgress.current || retryCreation || uploadingImage) return;
    const input = getPublicationPreview();
    saveInProgress.current = true;
    setPublicationPending(true);
    setError(null);
    publicationApproval.current = null;
    try {
      const quality = await fetchPublicationQuality(
        '/api/catalog/products/publication-quality',
        input,
      );
      setPublicationReview({ key: JSON.stringify(input), quality, action });
      publicationRegion.current?.focus();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'بررسی شرایط انتشار در دسترس نیست.');
    } finally {
      saveInProgress.current = false;
      setPublicationPending(false);
    }
  }
  function getDraftSnapshot(): DraftSnapshot {
    const { title, description, canonicalPath, noIndex, ogMediaId } = seo;
    return {
      payload: {
        main: mainFields,
        settings: {
          categoryIds: assignedCategoryIds,
          relatedIds,
          complementIds,
          platingTypes,
          preferredCategoryId,
          purchaseMode,
          sizeMode,
          sizeGroupId,
          templateSelection,
          appliedTemplateId: appliedTemplateId ?? '',
          platingEdited,
          sizeEdited,
          referencesReviewed,
          status: draftStatus,
          ...(editedSourcing ? { sourcing: editedSourcing } : {}),
        },
        attributes,
        variants,
        typed: typedOverrides,
        gift: giftOverrides,
        seo: { title, description, canonicalPath, noIndex, ogMediaId },
      },
      ...describeDraftImages(images, imageUploads.preparedId),
      seoImage: seo.ogMedia,
    };
  }
  const previewForm = mode === 'create' && allowStorefrontPreview && !!draftEditor;
  const previewSaved = mode === 'edit' && allowStorefrontPreview && product?.status === 'DRAFT';
  const previewRevision =
    previewForm || previewSaved
      ? JSON.stringify({
          mainFields,
          assignedCategoryIds,
          purchaseMode,
          sizeMode,
          sizeGroupId,
          attributes,
          typedInputs,
          variants,
          images: images.map(({ id, altText }) => [id, altText]),
          savedVersion: product?.updatedAt,
        })
      : '';

  async function loadStorefrontPreview(signal: AbortSignal): Promise<ProductStorefrontPreview> {
    if (previewSaved && product) {
      const detail = await readProductPreview<ProductStorefrontPreview['product']>(
        `/api/catalog/products/${product.id}/storefront-preview`,
        signal,
      );
      const capturedAt = new Date().toISOString();
      return {
        product: detail,
        revision: capturedAt,
        updatedAt: capturedAt,
        source: 'catalog',
        images: [],
      };
    }
    if (!draftEditor?.previewVersion) throw new Error('ابتدا وضعیت ذخیرهٔ پیش‌نویس را بررسی کنید.');
    const snapshot = getDraftSnapshot();
    const projected = projectProductForm({
      id: draftEditor.id,
      snapshot,
      data,
      preview: getPublicationPreview(),
      definitions: applicableManualDefinitions,
    });
    const version = await draftEditor.previewVersion(snapshot, signal);
    signal.throwIfAborted();
    const previews = await readFormPreviewImages(
      images,
      signal,
      snapshot.images.map(({ uploadId }) =>
        uploadId ? draftImageUrl(draftEditor.id, uploadId) : undefined,
      ),
    );
    const { updatedAt } = await readProductPreview<{ updatedAt: string }>(
      `${draftPath(draftEditor.id)}/storefront-preview?version=${version}`,
      signal,
    );
    return {
      product: projected,
      revision: String(version),
      updatedAt,
      source: 'form',
      images: previews,
      missingImages: images.length - previews.length,
    };
  }
  const currentDraftText = draftEditor ? snapshotText(getDraftSnapshot()) : '';
  const notifyDraftChange = useEffectEvent(() => draftEditor?.onChange(getDraftSnapshot()));
  useEffect(() => {
    if (currentDraftText) notifyDraftChange();
  }, [currentDraftText, images]);
  const prepareDraftImages = useEffectEvent(async () => {
    for (const image of images) {
      if (
        image.kind !== 'saved' &&
        !imageUploads.statuses[image.id] &&
        !imageUploads.preparedId(image.id)
      ) {
        await imageUploads.prepare(image);
      }
    }
  });
  useEffect(() => {
    if (draftEditor?.canPrepare && !pending && !retryCreation) void prepareDraftImages();
  }, [draftEditor?.canPrepare, images, pending, retryCreation]);
  const normalizedSlug = (slug: string) => (slug === product?.slug ? slug : slug.trim());
  const typedSlug = normalizedSlug(mainFields.slug);
  const validSlug =
    typedSlug !== '' && (typedSlug === product?.slug || isValidProductSlug(typedSlug));
  const canonicalDefaultPath = validSlug ? `/products/${typedSlug}` : undefined;
  const previousSelfCanonical = product ? `/products/${product.slug}` : undefined;
  const canonicalPath =
    product &&
    typedSlug !== product.slug &&
    (seo.canonicalPath.trim() === previousSelfCanonical ||
      seo.canonicalPath.trim() === `${previousSelfCanonical}/`)
      ? ''
      : seo.canonicalPath;
  const identityInput: ProductIdentityRequest = {
    name: mainFields.name.trim(),
    slug: typedSlug,
    productId: product?.id,
    supplierImportDraftId: importDraft?.id,
    skus: mode === 'create' ? variants.map(({ sku }) => sku.trim()).filter(Boolean) : [],
  };
  const identityKey = productIdentityKey(identityInput);
  const visibleIdentityReview = identityReview?.key === identityKey ? identityReview : undefined;
  const reviewNameBeforeSave = mode === 'create' || identityInput.name !== product?.name;

  async function checkCurrentIdentity() {
    if (saveInProgress.current || !identityInput.name || !validSlug) return;
    saveInProgress.current = true;
    setPending(true);
    try {
      setIdentityReview({ key: identityKey, result: await loadProductIdentity(identityInput) });
    } finally {
      saveInProgress.current = false;
      setPending(false);
    }
  }

  function attributeContext(memberships: readonly string[]) {
    const applicable = attributeDefinitions.filter((definition) =>
      definitionApplies(definition, memberships),
    );
    return {
      definitions: attributeDefinitions,
      applicable,
      gifts: productGiftFields(giftOptions, applicable, memberships, activeCategories),
      stored: storedTyped,
      typedInputs,
      giftInputs,
      appliedVersions: quickVersions,
      textAttributes: attributes,
    };
  }

  function previewQuickAttributes(text: string) {
    return previewProductAttributes(text, attributeContext(assignedCategoryIds));
  }

  function previewFullProduct(text: string) {
    return previewProductPaste(text, {
      mode,
      data,
      fields: mainFields,
      seo,
      categories: assignedCategoryIds,
      primaryCategoryId,
      sizeGroupId,
      sizeMode,
      variants,
      attributeContext,
      attributesAvailable: !attributesFailed,
    });
  }

  function applyFullProduct(plan: ProductPastePlan) {
    if (plan.fields.salePriceToman !== undefined) setAppliedCalculatorPrice(undefined);
    if (plan.fields.salePriceToman !== undefined || plan.fields.compareAtPriceToman !== undefined)
      setConfirmedPriceReview('');
    setMainFields((current) => ({ ...current, ...plan.fields }));
    if (plan.fields.defaultPlatingType !== undefined) setPlatingEdited(true);
    if (plan.fields.slug !== undefined) setSlugError('');
    if (duplicate && (plan.fields.brandId !== undefined || plan.fields.countryId !== undefined)) {
      setReferencesReviewed(false);
    }
    setSeo((current) => ({ ...current, ...plan.seo }));
    if (plan.categories) applyCategorySelection(plan.categories);
    if (plan.primaryCategoryId) setPreferredCategoryId(plan.primaryCategoryId);
    if (
      mode === 'create' &&
      templates !== undefined &&
      (plan.categories || plan.primaryCategoryId)
    ) {
      const memberships = plan.categories ?? assignedCategoryIds;
      const preferred = plan.primaryCategoryId ?? preferredCategoryId;
      const selectedCategory = availableTemplates.find(
        ({ id }) => id === templateSelection,
      )?.categoryId;
      const selection =
        selectedCategory &&
        (!memberships.includes(selectedCategory) ||
          (memberships.includes(preferred) && preferred !== selectedCategory))
          ? 'auto'
          : templateSelection;
      const template = selectProductTemplate(
        availableTemplates,
        selection,
        memberships,
        preferred,
        activeCategories,
      );
      setTemplateSelection(selection);
      setAppliedTemplateId(template?.id);
      if (
        activeTemplate?.id !== template?.id &&
        !platingEdited &&
        plan.fields.defaultPlatingType === undefined
      ) {
        setMainFields((current) => ({
          ...current,
          defaultPlatingType: template?.defaultPlatingType ?? 'none',
        }));
      }
      if (
        activeTemplate?.id !== template?.id &&
        !sizeEdited &&
        !plan.sizeGroupId &&
        !variants.some(({ sizeId }) => sizeId !== 'none') &&
        !plan.variants.some(({ fields }) => fields.sizeId && fields.sizeId !== 'none')
      ) {
        setSizeMode(template?.sizeGroupId ? 'SIZED' : 'NONE');
        setSizeGroupId(template?.sizeGroupId ?? 'none');
      }
    }
    if (plan.sizeGroupId) {
      setSizeGroupId(plan.sizeGroupId);
      setSizeMode('SIZED');
      setSizeEdited(true);
    }
    if (plan.variants.length) {
      setVariants((current) => {
        const byId = new Map(current.map((variant) => [variant.id, variant]));
        if (current.length === 1 && plan.variants.some((patch) => !patch.id)) {
          const first = current[0];
          byId.set(first.id, { ...first, ...effectivePrices(first) });
        }
        for (const patch of plan.variants) {
          const variant = (patch.id ? byId.get(patch.id) : undefined) ?? createVariant();
          byId.set(variant.id, { ...variant, ...patch.fields, pasteKey: patch.key });
        }
        return [...byId.values()];
      });
    }
    if (plan.attributes.length) applyQuickAttributes(plan.attributes);
  }

  function applyQuickAttributes(rows: Extract<ProductAttributePreview, { ok: true }>['rows']) {
    const nextTyped = { ...typedOverrides };
    const nextGift = { ...giftOverrides };
    const nextVersions = new Map(quickVersions);
    const nextErrors = { ...typedErrors };
    const nextText = [...attributes];
    let textChanged = false;

    for (const { key, value, change } of rows) {
      if (!change) continue;
      if (change.kind === 'text') {
        const index = change.id
          ? nextText.findIndex(({ id }) => id === change.id)
          : nextText.findIndex((row) => !row.key.trim() && !row.value.trim());
        const current = nextText[index];
        const replacement = {
          id: current?.id ?? createAttributeId(),
          key: current?.key || key,
          value,
        };
        if (index >= 0) nextText[index] = replacement;
        else nextText.push(replacement);
        textChanged = true;
        continue;
      }
      const { code, version, revision, value: parsed } = change;
      nextVersions.set(code, { version, revision });
      if (change.kind === 'gift') nextGift[code] = giftValueCodes(parsed);
      else {
        nextTyped[code] = { text: attributeValueText(parsed) };
        delete nextErrors[code];
      }
    }

    setTypedInputs(nextTyped);
    setGiftInputs(nextGift);
    setQuickVersions(nextVersions);
    setTypedErrors(nextErrors);
    if (textChanged) {
      setAttributes(nextText);
      setLegacyOpen(true);
    }
  }

  async function previewAutomaticSkus() {
    if (suggestingSku) return;
    const rows = variants.filter((variant) => !variant.sku.trim()).slice(0, 100);
    if (!rows.length) return;
    setSuggestingSku(true);
    setSkuPreviewError('');
    try {
      const codes = await loadSkuSuggestions(rows.length);
      setSkuSuggestions((current) => ({
        ...current,
        ...Object.fromEntries(rows.map(({ id }, index) => [id, codes[index]])),
      }));
    } catch (caught) {
      setSkuPreviewError(caught instanceof Error ? caught.message : 'پیش‌نمایش SKU دریافت نشد.');
    } finally {
      setSuggestingSku(false);
    }
  }

  async function persistProduct(
    body: string,
    relatedIds: readonly string[],
    action: DraftCreationAction,
  ) {
    const endpoint = duplicate
      ? `/api/catalog/products/${duplicate.sourceId}/duplicates`
      : mode === 'create'
        ? '/api/catalog/products'
        : `/api/catalog/products/${product?.id}`;
    const response = await fetch(endpoint, {
      method: mode === 'create' ? 'POST' : 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    const data = (await response.json().catch(() => null)) as { id?: unknown } | null;
    if (!response.ok) {
      const message = apiError(data);
      const quality = publicationError(data);
      if (quality) {
        publicationApproval.current = null;
        setPublicationReview({ key: JSON.stringify(getPublicationPreview()), quality, action });
        publicationRegion.current?.focus();
      }
      if (mode === 'create' && !needsCatalogCreationRetry(response.status)) {
        createAttempt.current = null;
        await draftEditor?.recordAttempt();
      }
      const duplicate = variants.find(
        ({ sku }) => message === `SKU «${sku.trim()}» قبلاً ثبت شده است.`,
      );
      if (duplicate) setVariantErrors({ [duplicate.id]: { sku: message } });
      if (
        message === 'اسلاگ محصول قبلاً ثبت شده است.' ||
        message === 'این اسلاگ به آدرس قبلی محصول دیگری تعلق دارد.'
      )
        setSlugError(message);
      if (message === 'This supplier product draft was already imported.') {
        throw new Error(PRODUCT_SOURCE_CONFLICT);
      }
      throw new Error(message);
    }
    const createdProductId = mode === 'create' && typeof data?.id === 'string' ? data.id : null;
    if (mode === 'create' && !createdProductId) {
      throw new Error('شناسهٔ محصول از پاسخ ثبت دریافت نشد.');
    }
    const savedProductId = createdProductId ?? product?.id;
    if (savedProductId && mode === 'edit') {
      const relationResponse = await fetch(`/api/catalog/products/${savedProductId}/relations`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relatedProductIds: relatedIds }),
      });
      if (!relationResponse.ok)
        throw new Error(apiError(await relationResponse.json().catch(() => null)));
    }
    createAttempt.current = null;
    setRetryCreation(false);
    if (!createdProductId) {
      router.push('/products');
      router.refresh();
      return;
    }

    creationSucceeded.current = true;
    draftEditor?.finish();
    const nextTemplate = templates !== undefined ? (activeTemplate?.id ?? 'raw') : undefined;
    if (action === 'next') {
      const query = new URLSearchParams({
        template: nextTemplate ?? 'raw',
        after: createdProductId,
      });
      router.push(`/products/new?${query}`);
      return;
    }
    if (duplicate || action === 'details' || action === 'draft') {
      router.push(`/products/${createdProductId}/edit`);
    } else {
      router.push(
        `/variants/${createdProductId}${nextTemplate ? `?template=${nextTemplate}` : ''}`,
      );
    }
    router.refresh();
  }

  function finishSave() {
    if (creationSucceeded.current) return;
    saveInProgress.current = false;
    setSubmittingAction(undefined);
    setPending(false);
  }

  async function retryProductCreation() {
    const attempt = createAttempt.current;
    if (!attempt || saveInProgress.current) return;
    saveInProgress.current = true;
    setPending(true);
    setError(null);
    try {
      await persistProduct(attempt.body, [], attempt.action);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : apiError(null));
      setRetryCreation(Boolean(createAttempt.current));
    } finally {
      finishSave();
    }
  }

  function handleCreationShortcut(event: KeyboardEvent<HTMLFormElement>) {
    if (
      event.defaultPrevented ||
      event.key !== 'Enter' ||
      event.ctrlKey === event.metaKey ||
      event.altKey ||
      event.repeat ||
      event.nativeEvent.isComposing ||
      !(event.target instanceof HTMLElement) ||
      !event.currentTarget.contains(event.target) ||
      event.target.closest('textarea, [contenteditable], [role="combobox"], [role="listbox"]')
    )
      return;

    if (event.shiftKey) {
      if (!creationPreview.current) return;
      event.preventDefault();
      creationPreview.current.open = true;
      previewSummary.current?.focus();
    } else if (saveDraftButton.current && !saveDraftButton.current.disabled) {
      event.preventDefault();
      event.currentTarget.requestSubmit(saveDraftButton.current);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveInProgress.current || uploadingImage) return;
    if (mode === 'create' && createAttempt.current) {
      setError('ابتدا نتیجهٔ درخواست قبلی را با «پیگیری همان ثبت» مشخص کنید.');
      return;
    }
    if (categoryChange || templateChange || sizeChange || removedVariant) {
      setError('ابتدا تغییر در انتظار بازبینی را تأیید یا لغو کنید.');
      return;
    }
    if (attributesFailed) {
      setError('تعریف یا مقدار ویژگی‌ها دریافت نشد. پس از برقراری اتصال صفحه را تازه کنید.');
      return;
    }
    const formData = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const submittedAction =
      showCreationActions &&
      submitter instanceof HTMLButtonElement &&
      submitter.name === 'productAction'
        ? submitter.value
        : undefined;
    const action =
      submittedAction === 'details' || submittedAction === 'next' || submittedAction === 'draft'
        ? submittedAction
        : 'create';
    const publish =
      showCreationActions && action !== 'draft' && formData.get('status') === 'ACTIVE';
    if (
      publish &&
      (!currentPublication ||
        currentPublication.quality.blockers.length ||
        publicationApproval.current !== currentPublication.key)
    ) {
      await reviewPublication(action);
      return;
    }
    const kind = (formData.get('kind') || null) as ProductKind | null;
    if (kind === 'WATCH' && (mode === 'create' || product?.kind !== kind)) {
      setError('ساعت در کاتالوگ فروشگاه پذیرفته نمی‌شود.');
      return;
    }
    if (mode === 'create' && !kind) {
      setError('نوع کالا را مشخص کنید.');
      return;
    }
    const name = String(formData.get('name') ?? '').trim();
    const slug = normalizedSlug(String(formData.get('slug') ?? ''));
    const { values: priceValues, errors: priceErrors } = parseVariantNumbers({
      salePriceToman: String(formData.get('salePriceToman') ?? ''),
      compareAtPriceToman: String(formData.get('compareAtPriceToman') ?? ''),
    });
    const { salePriceToman, compareAtPriceToman } = priceValues;
    const shortDescription = optionalText(formData, 'shortDescription');
    const description = optionalText(formData, 'description');

    if (!name || !slug) {
      setError('نام و اسلاگ محصول الزامی هستند.');
      return;
    }
    if (slug !== product?.slug && !isValidProductSlug(slug)) {
      setSlugError(INVALID_PRODUCT_SLUG);
      setError('اسلاگ محصول را بررسی کنید.');
      return;
    }
    if (shortDescription && wordCount(shortDescription) > 7) {
      setError('توضیح کوتاه محصول حداکثر باید ۷ واژه باشد.');
      return;
    }
    if (Object.keys(priceErrors).length) {
      setError('قیمت‌های پیش‌فرض باید مبلغ صحیح و نامنفی به تومان باشند.');
      return;
    }
    if (
      salePriceToman !== undefined &&
      compareAtPriceToman !== undefined &&
      compareAtPriceToman <= salePriceToman
    ) {
      setError('قیمت قبل از تخفیف باید بیشتر از قیمت فروش باشد.');
      return;
    }
    if (
      reviewPrices &&
      storedSingle &&
      (confirmedPriceReview !== priceReviewKey || !storedSingle.updatedAt)
    ) {
      setError(
        storedSingle.updatedAt
          ? 'اثر قیمت روی تک‌تنوع را در بخش قیمت‌گذاری بازبینی و تأیید کنید.'
          : 'نسخهٔ فعلی تنوع خوانده نشد. صفحه را تازه کنید.',
      );
      return;
    }
    if (!isValidSeoCanonicalPath(canonicalPath.trim(), '/products/')) {
      setError('canonical محصول باید یک مسیر امن زیر /products/ و بدون query یا fragment باشد.');
      return;
    }

    const normalizedAttributes = attributes.map((attribute, index) => ({
      key: attribute.key.trim().replace(/\s+/g, ' '),
      value: attribute.value.trim(),
      sortOrder: index + 1,
    }));
    if (normalizedAttributes.some((attribute) => !attribute.key || !attribute.value)) {
      setError('کلید و مقدار همه ویژگی‌های محصول الزامی هستند.');
      return;
    }
    if (
      normalizedAttributes.some(
        (attribute) => attribute.key.length > 100 || attribute.value.length > 500,
      )
    ) {
      setError('کلید ویژگی حداکثر ۱۰۰ و مقدار آن حداکثر ۵۰۰ نویسه می‌تواند باشد.');
      return;
    }
    const newTextWithDefinition = normalizedAttributes.find((attribute) => {
      const existed = initialAttributes.some(
        ({ key, value }) =>
          key.trim().replace(/\s+/g, ' ') === attribute.key && value.trim() === attribute.value,
      );
      return !existed && resolveLegacyAttribute(attribute.key, applicableManualDefinitions);
    });
    if (newTextWithDefinition) {
      setError(
        `«${newTextWithDefinition.key}» ویژگی ساختاریافته دارد. مقدار را همان‌جا وارد کنید.`,
      );
      return;
    }

    const changedDefinition = applicableDefinitions.find(({ code, version }) => {
      const expected = quickVersions.get(code);
      return (
        expected &&
        (expected.version !== version ||
          expected.revision !== (storedTyped.get(code)?.revision ?? 0))
      );
    });
    if (changedDefinition) {
      setError(
        `تعریف یا مقدار «${changedDefinition.label}» تغییر کرده است. در ورود سریع دوباره پیش‌نمایش بگیرید و مقدار را بازبینی کنید.`,
      );
      return;
    }
    if (
      !giftOptions &&
      applicableDefinitions.some(({ code }) => isGiftAttribute(code) && quickVersions.has(code))
    ) {
      setError(
        'گزینه‌های هدیه‌یاب تغییر کرده‌اند یا در دسترس نیستند. اطلاعات هدیه‌یاب را بازبینی کنید.',
      );
      return;
    }

    const typedAttributes: FormTypedAttribute[] = [];
    const fieldErrors: Record<string, string> = {};
    for (const definition of applicableManualDefinitions) {
      const { code, version } = definition;
      const input = typedInputs[code];
      if (!input) continue;
      const saved = storedTyped.get(code);
      const change = { code, definitionVersion: version, expectedRevision: saved?.revision ?? 0 };
      const text = input.text.trim();
      if (!text) {
        if (saved?.value != null) typedAttributes.push({ ...change, clear: true });
        continue;
      }
      if (text === attributeValueText(saved?.value ?? null) && saved?.definitionVersion === version)
        continue;
      try {
        typedAttributes.push(
          input.legacyValue
            ? { ...change, legacyValue: input.legacyValue }
            : { ...change, value: attributeValueFromText(text, definition) },
        );
      } catch (caught) {
        fieldErrors[code] = caught instanceof Error ? caught.message : 'مقدار ویژگی معتبر نیست.';
      }
    }
    setTypedErrors(fieldErrors);
    if (Object.keys(fieldErrors).length) {
      setError('مقدار ویژگی‌های مشخص‌شده را بررسی کنید.');
      return;
    }

    if (giftOptions) {
      for (const field of giftFields) {
        const { code, version, kind } = field.definition;
        const input = giftInputs[code];
        if (!input) continue;
        const saved = storedTyped.get(code);
        const previous = storedGift(code);
        const selected = giftCodesForSave(field, input, previous);
        if (quickVersions.has(code) && selected.length !== input.length) {
          setError(
            `گزینه‌های «${field.definition.label}» تغییر کرده‌اند. مقدار را دوباره پیش‌نمایش بگیرید یا در فرم اصلاح کنید.`,
          );
          return;
        }
        if (
          selected.length === previous.length &&
          selected.every((option) => previous.includes(option)) &&
          (!selected.length || !quickVersions.has(code) || saved?.definitionVersion === version)
        )
          continue;
        const change = { code, definitionVersion: version, expectedRevision: saved?.revision ?? 0 };
        const first = selected[0];
        if (first === undefined) typedAttributes.push({ ...change, clear: true });
        else
          typedAttributes.push({
            ...change,
            value: kind === 'SELECT' ? { optionCode: first } : { optionCodes: selected },
          });
      }
    }

    const attributeKeys = normalizedAttributes.map((attribute) =>
      attribute.key.toLocaleLowerCase('fa-IR'),
    );
    if (new Set(attributeKeys).size !== attributeKeys.length) {
      setError('کلید ویژگی‌های محصول نباید تکراری باشد.');
      return;
    }

    const brandId = String(formData.get('brandId') ?? 'none');
    const countryId = String(formData.get('countryId') ?? 'none');
    if (duplicate && !referencesReviewed && (brandId !== 'none' || countryId !== 'none')) {
      setError('برند و کشور را در فرم بازبینی و تأیید کنید.');
      document.getElementById('duplicate-review-references')?.focus();
      return;
    }
    const defaultPlatingType = String(formData.get('defaultPlatingType') ?? 'none');
    const platingTypes = formData.getAll('platingTypes').map(String);
    const relatedProductIds = formData.getAll('relatedProductIds').map(String);
    const preparation = toAsciiDigits(sourcing.preparationDays.trim());
    if (
      canEditSourcing &&
      editedSourcing &&
      preparation &&
      (!/^\d+$/.test(preparation) || Number(preparation) > 365)
    ) {
      setError('زمان آماده‌سازی محصول باید عدد صحیحی بین صفر تا ۳۶۵ روز باشد.');
      return;
    }
    const payload: Record<string, unknown> = {
      ...(canEditSourcing && productSourcing && editedSourcing
        ? {
            supplierIds: sourcing.supplierIds,
            preferredSupplierId: sourcing.preferredSupplierId,
            supplierPreparationDays: preparation ? Number(preparation) : null,
          }
        : {}),
      name,
      ...(kind && kind !== product?.kind ? { kind } : {}),
      slug,
      shortDescription: shortDescription ?? null,
      description: description ?? null,
      brandId: brandId === 'none' ? null : brandId,
      countryId: countryId === 'none' ? null : countryId,
      ...(mode === 'create' || saleChanged || synchronizeSale
        ? { salePriceToman: salePriceToman ?? null }
        : {}),
      ...(mode === 'create' || compareChanged
        ? { compareAtPriceToman: compareAtPriceToman ?? null }
        : {}),
      ...(reviewPrices && product
        ? {
            priceReview: {
              expectedSalePriceToman: product.salePriceToman,
              expectedCompareAtPriceToman: product.compareAtPriceToman,
              ...(storedSingle
                ? {
                    singleVariant: {
                      id: storedSingle.id,
                      expectedUpdatedAt: storedSingle.updatedAt,
                    },
                  }
                : {}),
              ...(synchronizeSale ? { synchronizeSale: true } : {}),
            },
          }
        : {}),
      categoryIds: formData.getAll('categoryIds').map(String),
      ...(primaryCategoryId !== 'auto'
        ? { primaryCategoryId }
        : product?.primaryCategoryId
          ? { primaryCategoryId: null }
          : {}),
      ...(mode === 'create' || attributes !== initialAttributes
        ? { attributes: normalizedAttributes }
        : {}),
      typedAttributes,
      ...(mode === 'edit' && acknowledged.length > 0
        ? { acknowledgedOutOfScopeAttributeCodes: acknowledged }
        : {}),
      defaultPlatingType: defaultPlatingType === 'none' ? null : defaultPlatingType,
      platingTypes,
      purchaseMode,
      ...seoEditorPayload({ ...seo, canonicalPath }),
      ...(!data.complementsFailed && (mode === 'edit' || complementIds.length)
        ? { complementProductIds: complementIds }
        : {}),
    };

    if (mode === 'create') {
      const status = (
        duplicate || action === 'draft' ? 'DRAFT' : String(formData.get('status') ?? 'DRAFT')
      ) as ProductStatus;
      const activeSizeIds = new Set(
        data.sizes
          .filter((size) => size.active && size.groupId === sizeGroupId)
          .map(({ id }) => id),
      );
      const skuCounts = new Map<string, number>();
      const sizeCounts = new Map<string, number>();
      for (const variant of variants) {
        const sku = variant.sku.trim().toLowerCase();
        skuCounts.set(sku, (skuCounts.get(sku) ?? 0) + 1);
        sizeCounts.set(variant.sizeId, (sizeCounts.get(variant.sizeId) ?? 0) + 1);
      }
      const errors: Record<string, DraftVariantErrors> = {};
      const normalizedVariants = variants.map((variant) => {
        const { values, errors: numericErrors } = parseVariantNumbers(variant);
        const row: DraftVariantErrors = { ...numericErrors };
        const sku = variant.sku.trim();
        if (sku && (skuCounts.get(sku.toLowerCase()) ?? 0) > 1) row.sku = 'SKU تکراری است.';
        if (sizeMode === 'SIZED') {
          if (!activeSizeIds.has(variant.sizeId)) row.size = 'سایزی فعال از گروه فعلی انتخاب کنید.';
          else if ((sizeCounts.get(variant.sizeId) ?? 0) > 1)
            row.size = 'این سایز در ردیف دیگری انتخاب شده است.';
        }
        const priceError = variantPriceError(variant, defaultPrices);
        if (priceError) row.salePriceToman ??= priceError;
        let initialInventory: { warehouseId: string; quantity: number } | undefined;
        if (variant.inventoryMode === 'OWN') {
          const quantity = parseInitialStockQuantity(variant.stockQuantity ?? '');
          const warehouse = selectedStockWarehouse(variant.stockWarehouseId);
          if (quantity === undefined && status === 'ACTIVE' && variant.active !== false) {
            row.stockQuantity = 'برای انتشار، تعداد موجودی اولیه را وارد کنید. صفر مجاز است.';
          } else if (quantity === null) {
            row.stockQuantity = 'تعداد باید عدد صحیح از ۰ تا ۲٬۱۴۷٬۴۸۳٬۶۴۷ باشد.';
          } else if (quantity !== undefined) {
            if (warehouse) initialInventory = { warehouseId: warehouse.id, quantity };
            else row.stockWarehouse = 'یک انبار فعال انتخاب کنید.';
          }
        }
        const components = variant.components.map((component) => ({
          variantId: component.variantId,
          quantity: Number(toAsciiDigits(component.quantity)),
        }));
        if (variant.inventoryMode === 'COMPONENTS') {
          if (purchaseMode !== 'COMPOSITE' || !components.length)
            row.components = 'برای گزینهٔ ترکیبی حداقل یک جزء مستقل انتخاب کنید.';
          else if (
            components.some(
              (component) =>
                component.variantId === variant.id ||
                !Number.isSafeInteger(component.quantity) ||
                component.quantity < 1 ||
                !variants.some(
                  (item) => item.id === component.variantId && item.inventoryMode === 'OWN',
                ),
            )
          ) {
            row.components = 'اجزا و تعداد مصرف هر جزء را بررسی کنید.';
          }
        }
        if (Object.keys(row).length) errors[variant.id] = row;
        return {
          ...variant,
          ...values,
          sku,
          name: variant.name.trim(),
          components,
          initialInventory,
          weightGrams: values.weightGrams,
          lengthMm: values.lengthMm,
          salePriceToman: values.salePriceToman,
          compareAtPriceToman: values.compareAtPriceToman,
        };
      });
      setVariantErrors(errors);
      if (Object.keys(errors).length) {
        setError('خطاهای کنار ردیف‌های تنوع را بررسی کنید.');
        return;
      }

      const single = normalizedVariants.length === 1 ? normalizedVariants[0] : undefined;
      if (
        single &&
        ((single.salePriceToman !== undefined &&
          salePriceToman !== undefined &&
          single.salePriceToman !== salePriceToman) ||
          (single.compareAtPriceToman !== undefined &&
            compareAtPriceToman !== undefined &&
            single.compareAtPriceToman !== compareAtPriceToman))
      ) {
        setError('قیمت نهایی محصول تک‌تنوع را در بخش تنوع‌ها مشخص کنید.');
        return;
      }
      const finalSalePrice = salePriceToman ?? single?.salePriceToman;
      const finalComparePrice = compareAtPriceToman ?? single?.compareAtPriceToman;

      if (!duplicate) payload.status = status;
      else {
        delete payload.seoCanonicalPath;
        delete payload.seoOgMediaId;
        delete payload.seoNoIndex;
        delete payload.priceReview;
      }
      if (relatedProductIds.length > 0) payload.relatedProductIds = relatedProductIds;
      if (importDraft) payload.supplierImportDraftId = importDraft.id;
      payload.sizeMode = sizeMode;
      payload.variants = normalizedVariants.map((variant) => ({
        ...(variant.sku
          ? { sku: variant.sku }
          : skuSuggestions[variant.id]
            ? { skuSuggestion: skuSuggestions[variant.id] }
            : {}),
        ...(purchaseMode === 'COMPOSITE' ? { draftRowId: variant.id } : {}),
        ...(variant.name ? { name: variant.name } : {}),
        ...(variant.weightGrams !== undefined ? { weightGrams: variant.weightGrams } : {}),
        ...(variant.lengthMm !== undefined ? { lengthMm: variant.lengthMm } : {}),
        ...(!single && variant.salePriceToman !== undefined
          ? { salePriceToman: variant.salePriceToman }
          : {}),
        ...(!single && variant.compareAtPriceToman !== undefined
          ? { compareAtPriceToman: variant.compareAtPriceToman }
          : {}),
        ...(sizeMode === 'SIZED' ? { sizeId: variant.sizeId } : {}),
        ...(variant.initialInventory ? { initialInventory: variant.initialInventory } : {}),
        ...(variant.inventoryMode === 'COMPONENTS'
          ? {
              inventoryMode: variant.inventoryMode,
              components: variant.components.map((component) => ({
                componentDraftRowId: component.variantId,
                quantity: component.quantity,
              })),
            }
          : {}),
        isActive: variant.active ?? true,
      }));
      delete payload.brandId;
      delete payload.countryId;
      delete payload.salePriceToman;
      delete payload.compareAtPriceToman;
      if (brandId !== 'none') payload.brandId = brandId;
      if (countryId !== 'none') payload.countryId = countryId;
      if (finalSalePrice !== undefined) payload.salePriceToman = finalSalePrice;
      if (finalComparePrice !== undefined) payload.compareAtPriceToman = finalComparePrice;
      if (payload.shortDescription === null) delete payload.shortDescription;
      if (payload.description === null) delete payload.description;
    }

    saveInProgress.current = true;
    setSubmittingAction(action);
    setPending(true);
    setError(null);
    setSlugError('');
    try {
      if (reviewNameBeforeSave || slug !== product?.slug) {
        const result = await loadProductIdentity(identityInput);
        const similarUnreviewed =
          reviewNameBeforeSave &&
          Boolean(result?.similarProducts.length) &&
          identityApproval.current !== identityKey;
        if (
          !result ||
          similarUnreviewed ||
          result.slugConflict ||
          result.supplierConflict ||
          result.conflictingSkus.length
        ) {
          setIdentityReview({ key: identityKey, result, action });
        }
        if (result?.slugConflict) setSlugError(PRODUCT_SLUG_CONFLICT);
        if (result?.conflictingSkus.length) {
          const taken = new Set(result.conflictingSkus);
          setVariantErrors(
            Object.fromEntries(
              variants
                .filter(({ sku }) => taken.has(sku.trim()))
                .map(({ id }) => [id, { sku: 'این SKU قبلاً ثبت شده است.' }]),
            ),
          );
        }
        if (
          similarUnreviewed ||
          result?.slugConflict ||
          result?.supplierConflict ||
          result?.conflictingSkus.length
        ) {
          identityReviewRegion.current?.focus();
          return;
        }
      }
      if (mode === 'create' && images.length > 0) {
        const media = [];
        for (const [index, image] of images.entries()) {
          const mediaId = await imageUploads.prepare(image);
          if (mediaId)
            media.push({
              mediaId,
              staged: true,
              sortOrder: index,
              isPrimary: index === 0,
              altText: image.altText?.trim() || name,
            });
        }
        if (media.length !== images.length)
          throw new Error('خطای تصاویر مشخص‌شده در گالری را بررسی کنید.');
        payload.media = media;
        payload.mediaSessionId = imageUploads.sessionId();
      }

      if (draftEditor) {
        payload.formDraftId = draftEditor.id;
        payload.formDraftVersion = await draftEditor.flush(getDraftSnapshot());
      }
      const body = mode === 'create' ? catalogCreationBody(payload) : JSON.stringify(payload);
      if (mode === 'create') {
        createAttempt.current = { body, action };
        await draftEditor?.recordAttempt(createAttempt.current);
      }
      await persistProduct(body, relatedProductIds, action);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : apiError(null));
      setRetryCreation(Boolean(createAttempt.current));
    } finally {
      finishSave();
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      onKeyDown={showCreationActions ? handleCreationShortcut : undefined}
      className="mt-6 space-y-4"
    >
      {error ? (
        <div ref={creationError} tabIndex={showCreationActions ? -1 : undefined}>
          <Alert tone="danger" title="ذخیره محصول ناموفق بود">
            {error}
          </Alert>
        </div>
      ) : null}
      {productSourcing ? (
        <ProductSourcingFields
          suppliers={productSourcing.suppliers}
          value={sourcing}
          canWrite={canEditSourcing}
          onChange={setEditedSourcing}
        />
      ) : productSourcing === null ? (
        <Alert tone="warning">فهرست تأمین‌کنندگان دریافت نشد.</Alert>
      ) : null}
      {previewForm || previewSaved ? (
        <ProductLivePreview
          load={loadStorefrontPreview}
          disabled={saveDisabled || (previewForm && !draftEditor?.previewVersion)}
          revisionKey={previewRevision}
          saved={previewSaved}
        />
      ) : null}
      {mode === 'edit' && publicationReview ? (
        <ProductPublicationReport quality={publicationReview.quality} existing />
      ) : null}

      {retryCreation ? (
        <Alert tone="warning" title="نتیجهٔ ثبت قبلی نیاز به بررسی دارد">
          <p>با پیگیری، همان اطلاعات و فایل‌های درخواست قبلی دوباره ارسال می‌شوند.</p>
          <Button
            type="button"
            className="mt-2"
            size="sm"
            loading={pending}
            onClick={() => void retryProductCreation()}
          >
            پیگیری همان ثبت
          </Button>
        </Alert>
      ) : null}

      {importDraft ? (
        <Alert tone="info" title="ساخت محصول از پیش‌نویس تأمین‌کننده">
          عنوان، توضیحات، ویژگی‌ها، وزن و تصاویر دریافت‌شده به این فرم منتقل شده‌اند. قیمت تک‌فروشی
          تأمین‌کننده فقط مرجع است و قیمت فروش باید توسط شما ثبت شود.
          {importDraft.sourceCategory ? (
            <p className="mt-1 text-sm">دستهٔ تأمین‌کننده «{importDraft.sourceCategory}»</p>
          ) : null}
          {!importedCategory ? (
            <p className="mt-1 text-sm">
              برای دستهٔ منبع نگاشت فعال وجود ندارد. دستهٔ محصول را در فرم بررسی و انتخاب کنید.
            </p>
          ) : null}
          {importDraft.sourceSku ? (
            <p className="mt-2">
              شناسهٔ SKU تأمین‌کننده <bdi dir="ltr">{importDraft.sourceSku}</bdi>
            </p>
          ) : null}
          <a
            href={importDraft.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="me-2 font-bold underline"
          >
            مشاهده صفحه منبع
          </a>
        </Alert>
      ) : null}

      {duplicate ? (
        <Alert tone="info" title="بازبینی پیش‌نویس مشابه">
          <p>
            اسلاگ تازه را وارد کنید. پس از ساخت پیش‌نویس می‌توانید در صفحهٔ ویرایش عکس و موجودی
            اضافه کنید.
          </p>
          {duplicate.notices.length ? (
            <ul className="mt-2 list-disc ps-4">
              {duplicate.notices.map((notice, index) => (
                <li key={index}>{notice}</li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}
      {mode === 'create' && templates !== undefined ? (
        <ProductFormTemplatePicker
          templates={availableTemplates}
          selection={templateSelection}
          active={activeTemplate}
          disabled={
            pending ||
            retryCreation ||
            Boolean(templateChange || categoryChange || sizeChange || removedVariant)
          }
          unavailable={templateUnavailable && templateSelection === 'raw'}
          failed={templatesFailed}
          onChoose={chooseTemplate}
        />
      ) : null}
      {templateChange?.origin === 'template' ? (
        <ProductTemplatePreview
          preview={templateChange.preview}
          onApply={(replacements) => applyTemplateChange(templateChange, replacements)}
          onCancel={() => setTemplateChange(null)}
        />
      ) : null}

      <ProductPaste
        disabled={
          pending || Boolean(categoryChange || templateChange || sizeChange || removedVariant)
        }
        preview={previewFullProduct}
        onApply={applyFullProduct}
      />

      <Card title="اطلاعات اصلی" description="نام، آدرس و توضیحاتی که در کاتالوگ استفاده می‌شوند">
        <div className="grid gap-4 md:grid-cols-2">
          <FormField
            id="product-kind"
            label="نوع کالا"
            hint="آویز با طرح ساعت از نوع زیورآلات است. برای انتشار، نوع کالا باید مشخص باشد."
            required={mode === 'create'}
          >
            {(props) => (
              <Select
                {...props}
                name="kind"
                value={mainFields.kind}
                onValueChange={(value) => setMainField('kind', value)}
                placeholder="انتخاب نوع کالا"
                required={mode === 'create'}
                options={PRODUCT_KIND_OPTIONS}
              />
            )}
          </FormField>
          <FormField id="product-name" label="نام محصول" required>
            {(props) => (
              <Input
                {...props}
                name="name"
                value={mainFields.name}
                onChange={(event) => setMainField('name', event.currentTarget.value)}
                placeholder="مثلاً انگشتر نقره نگین‌دار"
                disabled={pending}
                required
              />
            )}
          </FormField>
          <FormField
            id="product-slug"
            label="اسلاگ محصول"
            error={
              slugError ||
              (visibleIdentityReview?.result?.slugConflict ? PRODUCT_SLUG_CONFLICT : '')
            }
            hint={
              mode === 'edit'
                ? 'با تغییر اسلاگ، آدرس قبلی به‌صورت دائمی به آدرس جدید منتقل می‌شود.'
                : 'برای آدرس صفحه محصول؛ یکتا و بدون فاصله'
            }
            required
          >
            {(props) => (
              <Input
                {...props}
                name="slug"
                value={mainFields.slug}
                onChange={(event) => setMainField('slug', event.currentTarget.value)}
                placeholder="silver-stone-ring"
                dir="ltr"
                maxLength={220}
                disabled={pending}
                required
              />
            )}
          </FormField>
          <div
            className="space-y-2 md:col-span-2"
            role="region"
            aria-label="بررسی هویت محصول"
            ref={identityReviewRegion}
            tabIndex={-1}
          >
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void checkCurrentIdentity()}
              disabled={pending || retryCreation || !validSlug || !identityInput.name}
            >
              بررسی نام و شناسه‌ها
            </Button>
            {visibleIdentityReview ? (
              <ProductIdentityReview
                result={visibleIdentityReview.result}
                reviewRequired={reviewNameBeforeSave && !pending && !retryCreation}
                submitAction={visibleIdentityReview.action}
                onApprove={() => {
                  identityApproval.current = identityKey;
                }}
              />
            ) : null}
          </div>
          <FormField
            id="product-purchase-mode"
            label="مدل فروش محصول"
            hint="برای فروش مجموعه کامل و اجزای آن از «انتخاب ترکیب» استفاده کنید."
          >
            {(props) => (
              <Select
                {...props}
                name="purchaseMode"
                value={purchaseMode}
                onValueChange={(value) => {
                  const nextMode = value as ProductPurchaseMode;
                  setPurchaseMode(nextMode);
                  if (nextMode === 'SIMPLE') {
                    setVariants((current) =>
                      current.map((variant) => ({
                        ...variant,
                        inventoryMode: 'OWN',
                        components: [],
                      })),
                    );
                  }
                }}
                options={[
                  { value: 'SIMPLE', label: 'فروش معمولی' },
                  { value: 'COMPOSITE', label: 'انتخاب ترکیب یا اجزای محصول' },
                ]}
              />
            )}
          </FormField>
          <FormField
            id="product-short-description"
            label="توضیح کوتاه"
            hint="حداکثر ۷ واژه؛ کوتاه، توصیفی و بدون تکرار نام محصول"
            className="md:col-span-2"
          >
            {(props) => (
              <Input
                {...props}
                name="shortDescription"
                value={mainFields.shortDescription}
                onChange={(event) => setMainField('shortDescription', event.currentTarget.value)}
                placeholder="مثلاً طراحی مینیمال با درخشش ظریف"
                maxLength={120}
              />
            )}
          </FormField>
          <FormField
            id="product-description"
            label="توضیحات کامل"
            hint="ویژگی واقعی محصول، فرم طراحی، جنس، آبکاری، کاربرد و نکات نگهداری را طبیعی توضیح دهید؛ از تکرار مصنوعی کلمات کلیدی خودداری کنید."
            className="md:col-span-2"
          >
            {(props) => (
              <Textarea
                {...props}
                name="description"
                value={mainFields.description}
                onChange={(event) => setMainField('description', event.currentTarget.value)}
                placeholder="ویژگی‌ها، جنس، نحوه نگهداری و اطلاعات تکمیلی محصول"
              />
            )}
          </FormField>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="قیمت‌گذاری"
          description="این مبالغ پیش‌فرض هستند؛ قیمت ثبت‌شده روی هر تنوع اولویت دارد."
        >
          {importDraft?.supplierRetailPriceToman !== null &&
          importDraft?.supplierRetailPriceToman !== undefined ? (
            <Alert tone="info" className="mb-4">
              قیمت تک‌فروشی ثبت‌شده در سایت تأمین‌کننده:{' '}
              <strong>{toPersianDigits(importDraft.supplierRetailPriceToman)} تومان</strong>. این
              مبلغ فقط برای مقایسه نمایش داده شده و در قیمت فروش کپی نمی‌شود.
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="product-sale-price"
              label="قیمت فروش پیش‌فرض"
              error={formPriceErrors.salePriceToman}
            >
              {(props) => (
                <MoneyInput
                  {...props}
                  name="salePriceToman"
                  value={mainFields.salePriceToman}
                  wholeToman
                  onChange={(event) => {
                    setMainField('salePriceToman', event.currentTarget.value);
                    setAppliedCalculatorPrice(undefined);
                    setConfirmedPriceReview('');
                  }}
                  placeholder="مثلاً ۴٬۵۰۰٬۰۰۰"
                />
              )}
            </FormField>
            <FormField
              id="product-compare-price"
              label="قیمت قبل از تخفیف پیش‌فرض"
              error={formPriceErrors.compareAtPriceToman}
            >
              {(props) => (
                <MoneyInput
                  {...props}
                  name="compareAtPriceToman"
                  value={mainFields.compareAtPriceToman}
                  wholeToman
                  onChange={(event) => {
                    setMainField('compareAtPriceToman', event.currentTarget.value);
                    setConfirmedPriceReview('');
                  }}
                  placeholder="مثلاً ۵٬۲۰۰٬۰۰۰"
                />
              )}
            </FormField>
          </div>
          <ProductPriceCalculator
            sources={priceSources}
            disabled={pending || retryCreation}
            onApply={applyCalculatedPrice}
          />
          {reviewPrices && storedSingle && product ? (
            <div className="mt-4">
              <Alert tone="warning" title="بازبینی قیمت تک‌تنوع">
                <p>
                  کارت محصول از{' '}
                  {describePrices({
                    salePriceToman: String(product.salePriceToman ?? ''),
                    compareAtPriceToman: String(product.compareAtPriceToman ?? ''),
                  })}{' '}
                  به {describePrices(defaultPrices)}
                </p>
                <p>
                  تنوع <bdi dir="ltr">{storedSingle.sku}</bdi> از{' '}
                  {describePrices({
                    salePriceToman: String(
                      storedSingle.salePriceToman ?? product.salePriceToman ?? '',
                    ),
                    compareAtPriceToman: String(
                      storedSingle.compareAtPriceToman ?? product.compareAtPriceToman ?? '',
                    ),
                  })}{' '}
                  به{' '}
                  {describePrices({
                    salePriceToman: String(
                      (saleChanged || synchronizeSale ? proposedSalePrice : null) ??
                        storedSingle.salePriceToman ??
                        proposedSalePrice ??
                        '',
                    ),
                    compareAtPriceToman: String(
                      compareChanged
                        ? (proposedComparePrice ?? '')
                        : (storedSingle.compareAtPriceToman ?? proposedComparePrice ?? ''),
                    ),
                  })}
                </p>
                <div className="mt-2">
                  <Checkbox
                    label="اثر قیمت روی تک‌تنوع را تأیید می‌کنم"
                    checked={confirmedPriceReview === priceReviewKey}
                    disabled={pending}
                    onChange={(event) =>
                      setConfirmedPriceReview(event.currentTarget.checked ? priceReviewKey : '')
                    }
                  />
                </div>
              </Alert>
            </div>
          ) : null}
        </Card>

        <Card title="طبقه‌بندی" description="برند و کشور سازنده محصول">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="product-brand" label="برند">
              {(props) => (
                <Select
                  {...props}
                  name="brandId"
                  value={mainFields.brandId}
                  onValueChange={(value) => setMainField('brandId', value)}
                  options={[
                    { value: 'none', label: 'بدون برند' },
                    ...data.brands.map((item) => ({ value: item.id, label: item.name })),
                  ]}
                />
              )}
            </FormField>
            <FormField id="product-country" label="کشور سازنده">
              {(props) => (
                <Select
                  {...props}
                  name="countryId"
                  value={mainFields.countryId}
                  onValueChange={(value) => setMainField('countryId', value)}
                  options={[
                    { value: 'none', label: 'بدون کشور' },
                    ...data.countries.map((item) => ({ value: item.id, label: item.name })),
                  ]}
                />
              )}
            </FormField>
            {duplicate && (mainFields.brandId !== 'none' || mainFields.countryId !== 'none') ? (
              <Checkbox
                id="duplicate-review-references"
                label="برند و کشور این پیش‌نویس را بازبینی کردم"
                checked={referencesReviewed}
                disabled={pending}
                onChange={(event) => setReferencesReviewed(event.currentTarget.checked)}
              />
            ) : null}
          </div>
        </Card>
      </div>

      <Card
        title="آبکاری پیش‌فرض محصول"
        description="آبکاری انتخاب‌شده همراه خود محصول است و برای مشتری هزینه اضافه ندارد. سایر گزینه‌های آبکاری همچنان با نرخ تنظیم‌شده محاسبه می‌شوند."
      >
        <div className="space-y-5">
          <FormField id="product-default-plating" label="نوع آبکاری پیش‌فرض">
            {(props) => (
              <Select
                {...props}
                name="defaultPlatingType"
                value={mainFields.defaultPlatingType}
                onValueChange={(value) => setMainField('defaultPlatingType', value)}
                options={PRODUCT_PLATING_OPTIONS}
              />
            )}
          </FormField>
          <fieldset>
            <legend className="text-sm font-bold">آبکاری‌های سفارشی قابل انتخاب مشتری</legend>
            <p className="mt-1 text-xs leading-6 text-[var(--admin-color-muted)]">
              هزینه این گزینه‌ها بر اساس وزن تنوع و نرخ فعال تنظیمات آبکاری محاسبه می‌شود.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {[
                ['RHODIUM', 'رودیوم'],
                ['GOLD', 'طلایی'],
                ['ROSE_GOLD', 'رزگلد'],
              ].map(([value, label]) => (
                <Checkbox
                  key={value}
                  id={`product-plating-${value}`}
                  name="platingTypes"
                  value={value}
                  label={label}
                  checked={platingTypes.includes(value!)}
                  onChange={(event) => {
                    if (!value) return;
                    const checked = event.currentTarget.checked;
                    setPlatingTypes((current) =>
                      checked ? [...current, value] : current.filter((item) => item !== value),
                    );
                  }}
                />
              ))}
            </div>
          </fieldset>
        </div>
      </Card>

      <Card
        id="product-publication-categories"
        title="دسته‌بندی‌ها"
        description="محصول می‌تواند در چند دسته نمایش داده شود"
      >
        {data.categories.length ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.categories.map((category) => (
                <Checkbox
                  key={category.id}
                  id={`category-${category.id}`}
                  name="categoryIds"
                  value={category.id}
                  label={category.name}
                  checked={assignedCategoryIds.includes(category.id)}
                  disabled={pending || retryCreation || Boolean(categoryChange || templateChange)}
                  onChange={(event) =>
                    previewCategorySelection(category.id, event.currentTarget.checked)
                  }
                />
              ))}
            </div>
            <FormField
              id="product-primary-category"
              label="دستهٔ اصلی برای مسیر راهنما"
              hint="از دسته‌های انتخاب‌شده یک مورد را تعیین کنید یا انتخاب خودکار فروشگاه را نگه دارید."
            >
              {(props) => (
                <Select
                  {...props}
                  value={primaryCategoryId}
                  disabled={pending || retryCreation || Boolean(categoryChange || templateChange)}
                  onValueChange={(value) => {
                    if (mode === 'create' && templates !== undefined) {
                      previewTemplateChange(
                        templateSelection,
                        assignedCategoryIds,
                        value,
                        'category',
                      );
                    } else setPreferredCategoryId(value);
                  }}
                  options={[
                    { value: 'auto', label: 'انتخاب خودکار' },
                    ...data.categories
                      .filter(({ id }) => assignedCategoryIds.includes(id))
                      .map(({ id, name }) => ({ value: id, label: name })),
                  ]}
                />
              )}
            </FormField>
            {categoryChange ? (
              <Alert tone="warning" title="بازبینی تغییر دسته‌بندی">
                <p>
                  دامنهٔ «{categoryChange.affected.map(({ label }) => label).join('، ')}» با این
                  تغییر محدود می‌شود. انتخاب‌های تازهٔ خارج از دامنه در این ذخیره ارسال نمی‌شوند.
                  مقدارهای قبلی در سابقه حفظ می‌شوند.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={confirmCategorySelection}>
                    تأیید تغییر دسته
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCategoryChange(null)}
                  >
                    لغو تغییر دسته
                  </Button>
                </div>
              </Alert>
            ) : null}
            {templateChange?.origin === 'category' ? (
              <ProductTemplatePreview
                preview={templateChange.preview}
                onApply={(replacements) => applyTemplateChange(templateChange, replacements)}
                onCancel={() => setTemplateChange(null)}
              />
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-[var(--admin-color-muted)]">
            هنوز دسته‌بندی فعالی ثبت نشده است.
          </p>
        )}
      </Card>

      <Card
        title="محصولات مرتبط"
        description="برای پیشنهاد محصول مشابه یا جایگزین، با نام، اسلاگ یا SKU جست‌وجو کنید. این ارتباط در هر دو محصول نمایش داده می‌شود."
      >
        {(data.products ?? []).length ? (
          <RelatedProductPicker
            products={data.products ?? []}
            initialSelectedIds={relatedIds}
            onSelectionChange={setRelatedIds}
            disabled={pending}
          />
        ) : (
          <p className="text-sm text-[var(--admin-color-muted)]">
            محصول دیگری برای ارتباط‌سازی وجود ندارد.
          </p>
        )}
      </Card>

      <Card title="محصولات مکمل">
        {data.complementsFailed ? (
          <Alert tone="warning">فهرست مکمل‌ها دریافت نشد. برای ویرایش آن صفحه را تازه کنید.</Alert>
        ) : (data.products ?? []).length ? (
          <>
            {sourceComplements.length > 0 ? (
              <div className="mb-4 space-y-2 text-sm">
                <p>مکمل‌های محصول مبدأ را پیش از انتقال بررسی کنید.</p>
                <ul className="list-disc ps-5">
                  {sourceComplements.map((id) => (
                    <li key={id}>{data.products?.find((item) => item.id === id)?.name}</li>
                  ))}
                </ul>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() =>
                    setComplementIds((current) =>
                      [...new Set([...current, ...sourceComplements])].slice(0, 24),
                    )
                  }
                >
                  افزودن مکمل‌های مبدأ به پیش‌نویس
                </Button>
              </div>
            ) : null}
            <RelatedProductPicker
              products={data.products ?? []}
              initialSelectedIds={[]}
              complementIds={complementIds}
              onSelectionChange={setComplementIds}
              disabled={pending || retryCreation}
            />
          </>
        ) : (
          <p className="text-sm text-[var(--admin-color-muted)]">
            محصول دیگری برای انتخاب مکمل در دسترس نیست.
          </p>
        )}
      </Card>

      <Card
        id="product-publication-attributes"
        title="ویژگی‌های محصول"
        description="ویژگی‌های دسته و مشخصات متنی محصول در این بخش ثبت می‌شوند."
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending || attributes.length >= MAX_PRODUCT_TEXT_ATTRIBUTES}
              onClick={() => {
                setLegacyOpen(true);
                setAttributes((current) => [
                  ...current,
                  { id: createAttributeId(), key: '', value: '' },
                ]);
              }}
            >
              افزودن ویژگی متنی
            </Button>
            <ButtonLink
              href="/catalog-attributes"
              target="_blank"
              rel="noopener"
              variant="outline"
              size="sm"
              aria-label="مدیریت تعریف‌ها و گزینه‌ها (در زبانهٔ جدید)"
            >
              مدیریت تعریف‌ها و گزینه‌ها
            </ButtonLink>
          </div>
        }
      >
        {!attributesFailed ? (
          <ProductAttributeQuickInput
            disabled={pending || Boolean(categoryChange || templateChange)}
            preview={previewQuickAttributes}
            onApply={applyQuickAttributes}
          />
        ) : null}
        {attributesFailed ? (
          <Alert tone="danger">دریافت ویژگی‌های کاتالوگ انجام نشد. صفحه را تازه کنید.</Alert>
        ) : (
          <ProductAttributeFields
            className="mt-4"
            definitions={templateDefinitions}
            stored={storedTyped}
            inputs={typedInputs}
            legacy={attributes}
            reviewSourceValues={Boolean(importDraft)}
            errors={typedErrors}
            disabled={pending}
            onChange={setTypedInput}
          />
        )}
        {!attributesFailed && giftOptions !== undefined ? (
          <div id="product-publication-gift" tabIndex={-1} className="mt-4">
            <ProductGiftFields
              fields={giftFields}
              settings={giftOptions}
              selections={giftSelections}
              disabled={pending}
              featuredCodes={
                useTemplateLayout
                  ? (activeTemplate?.attributes ?? []).map(({ code }) => code)
                  : undefined
              }
              onChange={(code, selection) => {
                clearQuickVersion(code);
                setGiftInputs((current) => ({ ...current, [code]: selection }));
              }}
            />
          </div>
        ) : null}
        <details open={legacyOpen} onToggle={(event) => setLegacyOpen(event.currentTarget.open)}>
          <summary className="my-3 cursor-pointer text-sm font-semibold">
            مشخصات متنی و تاریخی
          </summary>
          {attributes.length > 0 ? (
            <div className="space-y-3">
              {attributes.map((attribute, index) => (
                <div
                  key={attribute.id}
                  className="rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] p-3"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--admin-color-muted)]">
                      ترتیب نمایش: {toPersianDigits(index + 1)}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={pending || index === 0}
                        aria-label={`انتقال ویژگی ${toPersianDigits(index + 1)} به بالا`}
                        onClick={() =>
                          setAttributes((current) => {
                            const next = [...current];
                            const [moved] = next.splice(index, 1);
                            if (!moved) return current;
                            next.splice(index - 1, 0, moved);
                            return next;
                          })
                        }
                      >
                        بالا
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={pending || index === attributes.length - 1}
                        aria-label={`انتقال ویژگی ${toPersianDigits(index + 1)} به پایین`}
                        onClick={() =>
                          setAttributes((current) => {
                            const next = [...current];
                            const [moved] = next.splice(index, 1);
                            if (!moved) return current;
                            next.splice(index + 1, 0, moved);
                            return next;
                          })
                        }
                      >
                        پایین
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={pending}
                        aria-label={`حذف ویژگی ${toPersianDigits(index + 1)}`}
                        onClick={() =>
                          setAttributes((current) =>
                            current.filter((item) => item.id !== attribute.id),
                          )
                        }
                      >
                        حذف
                      </Button>
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <FormField
                      id={`product-attribute-key-${attribute.id}`}
                      label={`کلید ویژگی ${toPersianDigits(index + 1)}`}
                      required
                    >
                      {(props) => (
                        <Input
                          {...props}
                          value={attribute.key}
                          maxLength={100}
                          placeholder="مثلاً جنس نگین"
                          disabled={pending}
                          onChange={(event) =>
                            setAttributes((current) =>
                              current.map((item) =>
                                item.id === attribute.id
                                  ? { ...item, key: event.target.value }
                                  : item,
                              ),
                            )
                          }
                        />
                      )}
                    </FormField>
                    <FormField
                      id={`product-attribute-value-${attribute.id}`}
                      label={`مقدار ویژگی ${toPersianDigits(index + 1)}`}
                      required
                    >
                      {(props) => (
                        <Input
                          {...props}
                          value={attribute.value}
                          maxLength={500}
                          placeholder="مثلاً زیرکونیا"
                          disabled={pending}
                          onChange={(event) =>
                            setAttributes((current) =>
                              current.map((item) =>
                                item.id === attribute.id
                                  ? { ...item, value: event.target.value }
                                  : item,
                              ),
                            )
                          }
                        />
                      )}
                    </FormField>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--admin-color-muted)]">
              هنوز ویژگی سفارشی برای این محصول ثبت نشده است.
            </p>
          )}
        </details>
      </Card>

      {mode === 'create' && !duplicate ? (
        <ProductImageGallery
          id="product-publication-gallery"
          description="تصاویر این گالری هنگام ساخت محصول ذخیره می‌شوند."
          disabled={pending || retryCreation}
          entries={images.map((image, index) => ({
            id: image.id,
            name:
              image.kind === 'local'
                ? image.file.name
                : image.kind === 'saved'
                  ? image.entry.name || 'تصویر پیش‌نویس'
                  : `تصویر تأمین‌کننده ${toPersianDigits(image.index + 1)}`,
            ...(image.kind === 'local' ? { file: image.file } : { url: image.url }),
            primary: index === 0,
            altText: image.altText?.trim() || mainFields.name.trim() || undefined,
            upload:
              imageUploads.statuses[image.id] ??
              (imageUploads.preparedId(image.id) ? { state: 'ready' } : undefined),
            error:
              image.kind === 'saved' && !image.entry.uploadId
                ? image.entry.kind === 'supplier'
                  ? 'تصویر منبع تغییر کرده یا در دسترس نیست. آن را حذف یا با فایل بازبینی‌شده جایگزین کنید.'
                  : 'فایل در این دستگاه در دسترس نیست. تصویر را دوباره انتخاب کنید.'
                : undefined,
          }))}
          onAdd={(files) => {
            const added = files.map(localProductImage);
            setImages((current) => [...current, ...added].slice(0, PRODUCT_IMAGE_LIMIT));
          }}
          onReplace={(id, file) => {
            imageUploads.discard(id);
            setImages((current) =>
              current.map((image) =>
                image.id === id
                  ? {
                      id: draftEditor ? crypto.randomUUID() : id,
                      kind: 'local',
                      file,
                      altText: image.altText,
                    }
                  : image,
              ),
            );
          }}
          onMove={(id, targetId) =>
            setImages((current) =>
              moveProductImage(
                current,
                id,
                current.findIndex((image) => image.id === targetId),
              ),
            )
          }
          onMakePrimary={(id) => setImages((current) => moveProductImage(current, id, 0))}
          onRemove={(id) => {
            imageUploads.discard(id);
            setImages((current) => current.filter((image) => image.id !== id));
          }}
          onUploadStop={imageUploads.stop}
          onUploadRetry={(id) => {
            const image = images.find((entry) => entry.id === id);
            if (image) void imageUploads.prepare(image);
          }}
          actions={(_entry, index) => {
            const image = images[index];
            return image?.kind === 'supplier' ? (
              <a
                href={supplierProductImagePath(image.draftId, image.index)}
                className="inline-flex min-h-8 items-center px-2 text-xs font-bold underline"
              >
                دانلود
              </a>
            ) : null;
          }}
          details={(entry) => (
            <FormField
              id={`draft-alt-${entry.id}`}
              label="متن جایگزین"
              hint="اگر خالی بماند، نام محصول ثبت می‌شود."
              className="mt-4"
            >
              {(props) => (
                <Input
                  {...props}
                  placeholder={mainFields.name.trim() || 'نام محصول'}
                  value={images.find(({ id }) => id === entry.id)?.altText ?? ''}
                  maxLength={255}
                  disabled={pending || retryCreation}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.preventDefault();
                  }}
                  onChange={(event) => {
                    const altText = event.currentTarget.value;
                    setImages((current) =>
                      current.map((image) =>
                        image.id === entry.id ? { ...image, altText } : image,
                      ),
                    );
                  }}
                />
              )}
            </FormField>
          )}
        >
          {images.some(({ kind }) => kind === 'supplier') ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-3"
              disabled={pending || retryCreation}
              onClick={() => {
                for (const image of images)
                  if (image.kind === 'supplier') imageUploads.discard(image.id);
                setImages((current) => current.filter(({ kind }) => kind !== 'supplier'));
              }}
            >
              حذف همهٔ تصاویر تأمین‌کننده
            </Button>
          ) : null}
        </ProductImageGallery>
      ) : null}

      <SeoEditor
        value={{ ...seo, canonicalPath }}
        onChange={setSeo}
        canonicalPlaceholder={canonicalDefaultPath ?? '/products/product-slug'}
        canonicalDefaultPath={canonicalDefaultPath}
        defaultTitle={mainFields.name || 'نام محصول'}
        uploadUrl="/api/catalog/media"
        idPrefix="product-seo"
        canonicalPrefix="/products/"
        textOnly={Boolean(duplicate)}
        disabled={pending}
      />

      {mode === 'create' ? (
        <Card
          id="product-publication-variants"
          title="تنوع‌ها و سایزبندی محصول"
          description="هر ردیف یک کالای قابل فروش با SKU مستقل است؛ همه تنوع‌های فعلی محصول را همین‌جا اضافه کنید."
          action={
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              type="button"
              onClick={() => addDraftVariants([], true)}
            >
              افزودن تنوع
            </Button>
          }
        >
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {duplicate ? (
              <p className="text-sm">وضعیت اولیه · پیش‌نویس</p>
            ) : (
              <FormField id="product-status" label="وضعیت اولیه" required>
                {(props) => (
                  <Select
                    {...props}
                    name="status"
                    {...(draftEditor
                      ? { value: draftStatus, onValueChange: setDraftStatus }
                      : { defaultValue: 'DRAFT' })}
                    required
                    options={[
                      { value: 'DRAFT', label: 'پیش‌نویس' },
                      { value: 'ACTIVE', label: 'منتشرشده', disabled: !activeWarehouses.length },
                    ]}
                  />
                )}
              </FormField>
            )}
            <FormField
              id="product-size-mode"
              label="نوع سایزبندی محصول"
              hint="این انتخاب برای تمام تنوع‌های این محصول اعمال می‌شود."
              required
            >
              {(props) => (
                <Select
                  {...props}
                  name="sizeMode"
                  value={sizeMode}
                  onValueChange={(value) => {
                    chooseSizeConfiguration({
                      mode: value as ProductSizeMode,
                      group: value === 'SIZED' ? sizeGroupId : 'none',
                    });
                  }}
                  required
                  options={[
                    { value: 'NONE', label: 'بدون سایز' },
                    { value: 'FREE_SIZE', label: 'فری‌سایز' },
                    { value: 'SIZED', label: 'سایزبندی‌شده' },
                  ]}
                />
              )}
            </FormField>
            {sizeMode === 'SIZED' ? (
              <FormField
                id="product-size-group"
                label="گروه سایزبندی"
                hint="فقط مقادیر همین گروه برای تنوع‌ها نمایش داده می‌شوند."
                required
              >
                {(props) => (
                  <Select
                    {...props}
                    value={sizeGroupId}
                    onValueChange={(value) => {
                      chooseSizeConfiguration({ mode: 'SIZED', group: value });
                    }}
                    options={[
                      { value: 'none', label: 'انتخاب گروه سایزبندی' },
                      ...data.sizeGroups
                        .filter((group) => group.active)
                        .map((group) => ({ value: group.id, label: group.name })),
                    ]}
                  />
                )}
              </FormField>
            ) : null}
          </div>

          {!duplicate && !activeWarehouses.length ? (
            <p className="mt-3 text-sm text-[var(--admin-color-muted)]">
              {initialStockWarehouses === null
                ? 'انبارها دریافت نشدند. برای ثبت موجودی و انتشار، پس از برقراری اتصال صفحه را تازه کنید.'
                : initialStockWarehouses === undefined
                  ? 'ثبت موجودی اولیه و انتشار هنگام ساخت به مجوز مشاهده و ویرایش انبار نیاز دارد.'
                  : 'انبار فعالی در دسترس نیست. می‌توانید محصول را پیش‌نویس ذخیره کنید.'}
            </p>
          ) : null}

          <div className="mt-4 space-y-2">
            <p className="text-sm text-[var(--admin-color-muted)]">
              SKU خالی هنگام ثبت به‌صورت خودکار تخصیص داده می‌شود. در صورت نیاز می‌توانید SKU را
              دستی وارد کنید.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={suggestingSku}
              disabled={pending || variants.every(({ sku }) => sku.trim())}
              onClick={() => void previewAutomaticSkus()}
            >
              پیش‌نمایش SKUهای خودکار
            </Button>
            {skuPreviewError ? (
              <p role="status" className="text-sm">
                {skuPreviewError}
              </p>
            ) : null}
          </div>

          {sizeMode === 'SIZED' && !data.sizes.some((size) => size.active) ? (
            <Alert tone="warning" className="mt-4">
              هنوز سایز فعالی تعریف نشده است. ابتدا از بخش «تنوع و سایزبندی» یک سایز بسازید.
            </Alert>
          ) : null}

          {sizeChange ? (
            <Alert tone="warning" title="بازبینی تغییر گروه سایز">
              سایزهای انتخاب‌شدهٔ ردیف‌ها باید برای گروه جدید دوباره تعیین شوند. مقادیر هر ردیف حفظ
              می‌شوند.
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => chooseSizeConfiguration(sizeChange, true)}
                >
                  تأیید تغییر سایزبندی
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setSizeChange(null)}>
                  لغو تغییر سایزبندی
                </Button>
              </div>
            </Alert>
          ) : null}
          {sizeMode === 'SIZED' && sizeGroupId !== 'none' ? (
            <VariantSizePicker
              key={sizeGroupId}
              choices={upcomingSizes}
              disabled={pending || Boolean(sizeChange)}
              onAdd={addDraftVariants}
            />
          ) : null}

          <VariantBatchControls
            rows={variants.map((row, index) => {
              const size = data.sizes.find(({ id }) => id === row.sizeId);
              return {
                id: row.id,
                label: `انتخاب تنوع ${toPersianDigits(index + 1)}${size ? ` · ${size.label}` : ''}${row.sku ? ` · ${row.sku}` : ''}`,
                values: {
                  weightGrams: row.weightGrams,
                  lengthMm: row.lengthMm,
                  ...(variants.length === 1
                    ? effectivePrices(row)
                    : {
                        salePriceToman: row.salePriceToman,
                        compareAtPriceToman: row.compareAtPriceToman,
                      }),
                },
              };
            })}
            selectedIds={selectedVariants}
            onSelectionChange={setSelectedVariants}
            onApply={applyDraftVariantBatch}
            disabled={pending || Boolean(sizeChange) || Boolean(removedVariant)}
          />

          {removedVariant ? (
            <Alert tone="warning" title="بازبینی حذف ردیف تنوع">
              ردیف از پیش‌نویس و فهرست اجزای وابسته کنار گذاشته می‌شود.
              {removalSurvivor && priceConflict(removalSurvivor) ? (
                <div className="space-y-1">
                  <p>کارت محصول · {describePrices(defaultPrices)}</p>
                  <p>تنوع باقی‌مانده · {describePrices(effectivePrices(removalSurvivor))}</p>
                </div>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => removeDraftVariant(removedVariant)}>
                  {removalSurvivor && priceConflict(removalSurvivor)
                    ? 'حذف و حفظ قیمت کارت'
                    : 'تأیید حذف ردیف'}
                </Button>
                {removalSurvivor && priceConflict(removalSurvivor) ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => removeDraftVariant(removedVariant, true)}
                  >
                    حذف و حفظ قیمت تنوع
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setRemovedVariant(null)}
                >
                  لغو حذف ردیف
                </Button>
              </div>
            </Alert>
          ) : null}

          {variants.length === 1 &&
          (variants[0].salePriceToman || variants[0].compareAtPriceToman) &&
          priceConflict(variants[0]) ? (
            <Alert tone="warning" title="بازبینی قیمت تک‌تنوع">
              <p>کارت محصول · {describePrices(defaultPrices)}</p>
              <p>تنوع · {describePrices(effectivePrices(variants[0]))}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => consolidatePrices(variants[0], true)}
                >
                  استفاده از قیمت تنوع
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => consolidatePrices(variants[0], false)}
                >
                  استفاده از قیمت کارت
                </Button>
              </div>
            </Alert>
          ) : null}

          <div className="mt-4 space-y-4">
            {variants.map((variant, index) => {
              const number = toPersianDigits(index + 1);
              const rowError = variantErrors[variant.id];
              const updateVariant = (updates: Partial<EditableProductVariant>) => {
                setVariants((current) =>
                  current.map((item) => (item.id === variant.id ? { ...item, ...updates } : item)),
                );
                setVariantErrors((current) => ({ ...current, [variant.id]: {} }));
              };
              return (
                <section
                  key={variant.id}
                  aria-label={`تنوع ${number}`}
                  className="rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)] p-4"
                >
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold">تنوع {number}</h3>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending || variants.length === 1}
                      type="button"
                      onClick={() => {
                        if (
                          variants.some((row) =>
                            row.components.some((part) => part.variantId === variant.id),
                          ) ||
                          (variants.length === 2 &&
                            variants.some((row) => row.id !== variant.id && priceConflict(row)))
                        ) {
                          setRemovedVariant(variant.id);
                        } else removeDraftVariant(variant.id);
                      }}
                    >
                      حذف تنوع
                    </Button>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {duplicate ? (
                      <Checkbox
                        id={`duplicate-variant-active-${variant.id}`}
                        label={`تنوع ${number} فعال باشد`}
                        checked={variant.active !== false}
                        disabled={pending}
                        onChange={(event) => updateVariant({ active: event.currentTarget.checked })}
                      />
                    ) : null}
                    {purchaseMode === 'COMPOSITE' ? (
                      <FormField
                        id={`product-variant-${variant.id}-inventory-mode`}
                        label={`نوع موجودی تنوع ${number}`}
                        hint="گزینه ترکیبی موجودی خود را از اجزای انتخاب‌شده می‌گیرد."
                      >
                        {(props) => (
                          <Select
                            {...props}
                            value={variant.inventoryMode}
                            disabled={pending}
                            onValueChange={(value) =>
                              updateVariant({
                                inventoryMode: value as VariantInventoryMode,
                                components: value === 'OWN' ? [] : variant.components,
                              })
                            }
                            options={[
                              { value: 'OWN', label: 'جزء مستقل با موجودی مستقیم' },
                              { value: 'COMPONENTS', label: 'گزینه ترکیبی از اجزا' },
                            ]}
                          />
                        )}
                      </FormField>
                    ) : null}
                    <FormField
                      id={`product-variant-${variant.id}-sku`}
                      error={rowError?.sku}
                      label={`SKU تنوع ${number}`}
                      hint={
                        skuSuggestions[variant.id] ? (
                          <>
                            پیشنهاد <bdi dir="ltr">{skuSuggestions[variant.id]}</bdi> · تخصیص نهایی
                            هنگام ثبت
                          </>
                        ) : (
                          'خالی برای تولید خودکار'
                        )
                      }
                    >
                      {(props) => (
                        <Input
                          {...props}
                          value={variant.sku}
                          placeholder={skuSuggestions[variant.id] ?? 'تولید خودکار'}
                          dir="ltr"
                          maxLength={100}
                          disabled={pending}
                          onChange={(event) => updateVariant({ sku: event.target.value })}
                        />
                      )}
                    </FormField>
                    <FormField
                      id={`product-variant-${variant.id}-name`}
                      label={`نام تنوع ${number}`}
                      hint="اختیاری"
                    >
                      {(props) => (
                        <Input
                          {...props}
                          value={variant.name}
                          placeholder={sizeMode === 'SIZED' ? 'مثلاً سایز ۵۲' : 'مثلاً مدل طلایی'}
                          maxLength={150}
                          disabled={pending}
                          onChange={(event) => updateVariant({ name: event.target.value })}
                        />
                      )}
                    </FormField>
                    {sizeMode === 'SIZED' ? (
                      <FormField
                        id={`product-variant-${variant.id}-size`}
                        error={rowError?.size}
                        label={`سایز تنوع ${number}`}
                        required
                      >
                        {(props) => (
                          <Select
                            {...props}
                            value={variant.sizeId}
                            disabled={pending}
                            required
                            onValueChange={(value) => updateVariant({ sizeId: value })}
                            options={[
                              { value: 'none', label: 'انتخاب سایز' },
                              ...data.sizes
                                .filter((size) => size.active && size.groupId === sizeGroupId)
                                .map((size) => ({ value: size.id, label: size.label })),
                            ]}
                          />
                        )}
                      </FormField>
                    ) : null}
                    <FormField
                      id={`product-variant-${variant.id}-weight`}
                      error={rowError?.weightGrams}
                      label={`وزن تنوع ${number} به گرم`}
                      hint="اختیاری؛ حداکثر سه رقم اعشار"
                    >
                      {(props) => (
                        <Input
                          {...props}
                          value={variant.weightGrams}
                          placeholder="مثلاً ۴٫۲۵"
                          inputMode="decimal"
                          disabled={pending}
                          onChange={(event) =>
                            updateVariant({
                              weightGrams: toPersianDigits(toAsciiDigits(event.target.value)),
                            })
                          }
                        />
                      )}
                    </FormField>
                    <FormField
                      id={`product-variant-${variant.id}-length`}
                      error={rowError?.lengthMm}
                      label={`طول تنوع ${number} به میلی‌متر`}
                    >
                      {(props) => (
                        <Input
                          {...props}
                          value={variant.lengthMm}
                          inputMode="numeric"
                          placeholder="مثلاً ۲۳۰"
                          disabled={pending}
                          onChange={(event) =>
                            updateVariant({
                              lengthMm: toPersianDigits(toAsciiDigits(event.target.value)),
                            })
                          }
                        />
                      )}
                    </FormField>
                    {variant.inventoryMode === 'OWN' && activeWarehouses.length > 0 ? (
                      <ProductInitialStockFields
                        id={`product-variant-${variant.id}`}
                        number={number}
                        warehouses={activeWarehouses}
                        warehouse={selectedStockWarehouse(variant.stockWarehouseId)}
                        quantity={variant.stockQuantity ?? ''}
                        quantityError={rowError?.stockQuantity}
                        warehouseError={rowError?.stockWarehouse}
                        disabled={pending || retryCreation}
                        onWarehouseChange={(stockWarehouseId) =>
                          updateVariant({ stockWarehouseId })
                        }
                        onQuantityChange={(stockQuantity) => updateVariant({ stockQuantity })}
                      />
                    ) : null}
                    {variants.length > 1 ? (
                      <>
                        <FormField
                          id={`product-variant-${variant.id}-sale-price`}
                          error={rowError?.salePriceToman}
                          label={`قیمت فروش تنوع ${number}`}
                          hint="اختیاری؛ جایگزین قیمت پیش‌فرض"
                        >
                          {(props) => (
                            <MoneyInput
                              {...props}
                              value={variant.salePriceToman}
                              placeholder="مثلاً ۴٬۷۰۰٬۰۰۰"
                              disabled={pending}
                              onChange={(event) =>
                                updateVariant({ salePriceToman: event.currentTarget.value })
                              }
                            />
                          )}
                        </FormField>
                        <FormField
                          id={`product-variant-${variant.id}-compare-price`}
                          error={rowError?.compareAtPriceToman}
                          label={`قیمت قبل از تخفیف تنوع ${number}`}
                          hint="اختیاری"
                        >
                          {(props) => (
                            <MoneyInput
                              {...props}
                              value={variant.compareAtPriceToman}
                              placeholder="مثلاً ۵٬۲۰۰٬۰۰۰"
                              disabled={pending}
                              onChange={(event) =>
                                updateVariant({ compareAtPriceToman: event.currentTarget.value })
                              }
                            />
                          )}
                        </FormField>
                      </>
                    ) : rowError?.salePriceToman ? (
                      <Alert tone="danger">{rowError.salePriceToman}</Alert>
                    ) : null}
                    {rowError?.components ? (
                      <Alert tone="danger">{rowError.components}</Alert>
                    ) : null}
                  </div>
                  {purchaseMode === 'COMPOSITE' && variant.inventoryMode === 'COMPONENTS' ? (
                    <fieldset className="mt-4 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] bg-white p-3">
                      <legend className="px-1 text-sm font-bold">اجزای مصرفی این گزینه</legend>
                      <p className="mb-3 text-xs leading-6 text-[var(--admin-color-muted)]">
                        با فروش یک عدد از این گزینه، تعداد تعیین‌شده از موجودی هر جزء کسر می‌شود.
                      </p>
                      <div className="space-y-3">
                        {variants
                          .filter(
                            (candidate) =>
                              candidate.id !== variant.id && candidate.inventoryMode === 'OWN',
                          )
                          .map((candidate) => {
                            const component = variant.components.find(
                              (item) => item.variantId === candidate.id,
                            );
                            return (
                              <div
                                key={candidate.id}
                                className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]"
                              >
                                <Checkbox
                                  id={`product-variant-${variant.id}-component-${candidate.id}`}
                                  label={
                                    candidate.name.trim() || candidate.sku.trim() || 'تنوع بدون نام'
                                  }
                                  description={
                                    candidate.sku.trim() ||
                                    skuSuggestions[candidate.id] ||
                                    'SKU خودکار هنگام ثبت'
                                  }
                                  checked={Boolean(component)}
                                  disabled={pending}
                                  onChange={(event) =>
                                    updateVariant({
                                      components: event.currentTarget.checked
                                        ? [
                                            ...variant.components,
                                            { variantId: candidate.id, quantity: '1' },
                                          ]
                                        : variant.components.filter(
                                            (item) => item.variantId !== candidate.id,
                                          ),
                                    })
                                  }
                                />
                                {component ? (
                                  <Input
                                    aria-label={`تعداد مصرف ${candidate.name.trim() || candidate.sku.trim()}`}
                                    value={component.quantity}
                                    inputMode="numeric"
                                    disabled={pending}
                                    onChange={(event) =>
                                      updateVariant({
                                        components: variant.components.map((item) =>
                                          item.variantId === candidate.id
                                            ? {
                                                ...item,
                                                quantity: toPersianDigits(
                                                  toAsciiDigits(event.currentTarget.value),
                                                ),
                                              }
                                            : item,
                                        ),
                                      })
                                    }
                                  />
                                ) : null}
                              </div>
                            );
                          })}
                      </div>
                    </fieldset>
                  ) : null}
                </section>
              );
            })}
          </div>
        </Card>
      ) : (
        <Card
          title="تنوع‌ها و سایزبندی"
          description={`این محصول ${toPersianDigits(product?.variants.length ?? 0)} تنوع دارد؛ SKU، سایز، وزن و وضعیت هر تنوع در بخش مستقل مدیریت می‌شود.`}
          action={
            product ? (
              <ButtonLink href={`/variants/${product.id}`} size="sm">
                مدیریت تنوع‌ها
              </ButtonLink>
            ) : null
          }
        >
          <p className="text-sm leading-7 text-[var(--admin-color-muted)]">
            تغییرات این فرم فقط اطلاعات اصلی محصول را ذخیره می‌کند و روی تنوع‌ها اثر نمی‌گذارد.
          </p>
        </Card>
      )}

      {showCreationActions ? (
        <Card
          title="آمادگی انتشار"
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={publicationPending}
              disabled={saveDisabled}
              onClick={() =>
                void reviewPublication(draftStatus === 'ACTIVE' ? 'create' : undefined)
              }
            >
              بازبینی انتشار
            </Button>
          }
        >
          <div ref={publicationRegion} tabIndex={-1} className="space-y-3">
            {currentPublication ? (
              <>
                <ProductPublicationReport quality={currentPublication.quality} />
                {currentPublication.action && !currentPublication.quality.blockers.length ? (
                  <Button
                    type="submit"
                    name="productAction"
                    value={currentPublication.action}
                    disabled={saveDisabled || publicationPending}
                    onClick={() => {
                      publicationApproval.current = currentPublication.key;
                    }}
                  >
                    تأیید و انتشار
                  </Button>
                ) : null}
              </>
            ) : (
              <p className="text-sm">
                {publicationReview
                  ? 'اطلاعات فرم تغییر کرده‌اند. برای دیدن نتیجهٔ تازه دوباره بازبینی کنید.'
                  : 'شرایط انتشار را با اطلاعات فعلی فرم بررسی کنید.'}
              </p>
            )}
          </div>
        </Card>
      ) : null}
      {showCreationActions ? (
        <Card>
          <details ref={creationPreview}>
            <summary
              ref={previewSummary}
              className="cursor-pointer rounded-sm text-sm font-semibold focus-visible:outline focus-visible:outline-2"
              aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
            >
              پیش‌نمایش ثبت
            </summary>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt>نام محصول</dt>
                <dd className="break-words">{mainFields.name.trim() || 'وارد نشده'}</dd>
              </div>
              <div>
                <dt>اسلاگ محصول</dt>
                <dd>
                  <bdi dir="ltr" className="break-all">
                    {typedSlug || '—'}
                  </bdi>
                </dd>
              </div>
              <div>
                <dt>قیمت کارت محصول</dt>
                <dd>{describePrices(defaultPrices)}</dd>
              </div>
              <div>
                <dt>تنوع و تصاویر</dt>
                <dd>
                  {formatAdminInteger(variants.length)} تنوع و {formatAdminInteger(images.length)}{' '}
                  تصویر
                </dd>
              </div>
            </dl>
          </details>
        </Card>
      ) : null}
      <div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap gap-2 rounded-[var(--admin-radius-lg)] border border-[var(--admin-color-border)] bg-white/95 p-3 shadow-[var(--admin-shadow-md)] backdrop-blur md:static md:justify-end md:border-0 md:bg-transparent md:p-0 md:shadow-none">
        {!showCreationActions ? (
          <ButtonLink href="/products" variant="outline" className="flex-1 md:flex-none">
            انصراف
          </ButtonLink>
        ) : null}
        <Button
          type="submit"
          loading={submittingAction === 'create'}
          disabled={saveDisabled}
          className="flex-1 basis-[45%] md:flex-none"
        >
          {duplicate ? 'ساخت پیش‌نویس مشابه' : mode === 'create' ? 'ساخت محصول' : 'ذخیره تغییرات'}
        </Button>
        {showCreationActions ? (
          <>
            <Button
              type="submit"
              name="productAction"
              value="next"
              variant="secondary"
              loading={submittingAction === 'next'}
              disabled={saveDisabled}
              className="flex-1 basis-[45%] md:flex-none"
            >
              ساخت و افزودن محصول بعدی
            </Button>
            <Button
              type="submit"
              name="productAction"
              value="details"
              variant="outline"
              loading={submittingAction === 'details'}
              disabled={saveDisabled}
              className="flex-1 basis-[45%] md:flex-none"
            >
              ساخت و مشاهدهٔ جزئیات
            </Button>
            <Button
              ref={saveDraftButton}
              type="submit"
              name="productAction"
              value="draft"
              variant="outline"
              loading={submittingAction === 'draft'}
              disabled={saveDisabled}
              aria-keyshortcuts="Control+Enter Meta+Enter"
              className="flex-1 basis-[45%] md:flex-none"
            >
              ذخیرهٔ پیش‌نویس
            </Button>
          </>
        ) : null}
        {showCreationActions ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2 md:contents">
            <ButtonLink href="/products" variant="ghost" size="sm">
              انصراف
            </ButtonLink>
            <p className="hidden text-xs text-[var(--admin-color-muted)] sm:block md:w-full md:text-end">
              پیش‌نویس با <kbd dir="ltr">Ctrl+Enter</kbd> یا <kbd dir="ltr">⌘+Enter</kbd> ·
              پیش‌نمایش با افزودن <kbd dir="ltr">Shift</kbd>
            </p>
          </div>
        ) : null}
      </div>
    </form>
  );
}
