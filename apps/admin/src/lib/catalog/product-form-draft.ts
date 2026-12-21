import type { ProductSourcingInput } from '@/lib/suppliers/suppliers-model';
import type { components } from '@hamidian/contracts';
import type { TypedFieldInput } from '@/components/catalog-attributes/product-attribute-fields';
import type {
  ProductFormProps,
  EditableProductAttribute,
  EditableProductVariant,
} from '@/components/products/product-form';
import type { SeoEditorValue } from '@/components/seo/seo-editor';
import type { ProductPasteFields } from './product-paste-preview';
import type { ProductPurchaseMode, ProductSizeMode } from './catalog-model';
import type { DraftProductImage } from './product-image-selection';
import type { SiteMedia } from '@/lib/site-settings/site-settings-model';

export type DraftImage = components['schemas']['ProductFormDraftImageDto'];
export type ServerProductDraft = components['schemas']['ProductFormDraftDto'];
export type ProductDraftPage = components['schemas']['ProductFormDraftPageDto'];

export type DraftPayload = {
  main: ProductPasteFields;
  settings: {
    categoryIds: readonly string[];
    preferredCategoryId: string;
    purchaseMode: ProductPurchaseMode;
    sizeMode: ProductSizeMode;
    sizeGroupId: string;
    templateSelection: string;
    appliedTemplateId: string;
    platingEdited: boolean;
    sizeEdited: boolean;
    referencesReviewed: boolean;
    status: string;
    relatedIds: readonly string[];
    complementIds?: readonly string[];
    platingTypes: readonly string[];
    sourcing?: ProductSourcingInput;
  };
  attributes: EditableProductAttribute[];
  typed: Record<string, TypedFieldInput>;
  gift: Record<string, readonly string[]>;
  variants: EditableProductVariant[];
  seo: Omit<SeoEditorValue, 'ogMedia'>;
};

export type DraftSnapshot = {
  payload: DraftPayload;
  images: DraftImage[];
  files: { id: string; file: File }[];
  seoImage?: SiteMedia | null;
};

export type DraftCreationAction = 'create' | 'details' | 'next' | 'draft';
export type DraftCreationAttempt = { body: string; action: DraftCreationAction };

export type ProductDraftEditor = {
  id: string;
  initial?: DraftSnapshot;
  attempt?: DraftCreationAttempt;
  canPrepare: boolean;
  onChange: (snapshot: DraftSnapshot) => void;
  flush: (snapshot: DraftSnapshot) => Promise<number>;
  previewVersion?: (snapshot: DraftSnapshot, signal: AbortSignal) => Promise<number>;
  recordAttempt: (attempt?: DraftCreationAttempt) => Promise<void>;
  finish: () => void;
};

export type ProductDraftWorkspaceProps = Omit<ProductFormProps, 'draftEditor'> & {
  draftId: string;
  ownerId: string;
  remote: ServerProductDraft | null;
  requested: boolean;
};

export function describeDraftImages(
  images: readonly DraftProductImage[],
  preparedId: (id: string) => string | undefined,
): Pick<DraftSnapshot, 'images' | 'files'> {
  return {
    images: images.map((image) => {
      const uploadId = preparedId(image.id);
      if (image.kind === 'saved') return { ...image.entry, altText: image.altText };
      return {
        id: image.id,
        kind: image.kind,
        name: image.kind === 'local' ? image.file.name.slice(0, 255) : '',
        ...(image.kind === 'supplier'
          ? { sourceIndex: image.index, sourceImageUrl: image.url }
          : {}),
        ...(image.altText ? { altText: image.altText } : {}),
        ...(uploadId ? { uploadId } : {}),
      };
    }),
    files: images.flatMap((image) =>
      image.kind === 'local' ? [{ id: image.id, file: image.file }] : [],
    ),
  };
}

export function draftValueText(value: unknown) {
  return JSON.stringify(value, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([left], [right]) => left.localeCompare(right)),
        )
      : value,
  );
}

export function snapshotText(snapshot: DraftSnapshot) {
  return draftValueText({ payload: snapshot.payload, images: snapshot.images });
}

export function persistedSnapshot(remote: ServerProductDraft): DraftSnapshot {
  if (remote.schemaVersion !== 1) throw new Error('نسخهٔ این فرم قابل بازیابی نیست.');
  return {
    payload: remote.payload as unknown as DraftPayload,
    images: remote.images,
    files: [],
    seoImage: remote.seoImage,
  };
}

export function draftImageUrl(draftId: string, uploadId: string) {
  return `/api/catalog/product-form-drafts/${draftId}/images/${uploadId}`;
}

export const draftPath = (draftId: string) => `/api/catalog/product-form-drafts/${draftId}`;
