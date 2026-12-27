export const attachmentFormats = {
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'application/pdf': 'PDF',
} as const;

export type AttachmentFormat = keyof typeof attachmentFormats;

export const financeDocumentSelection = {
  formats: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  maxFiles: 5,
  maxBytes: 5 * 1024 * 1024,
} as const satisfies { formats: readonly AttachmentFormat[]; maxFiles: number; maxBytes: number };

export const receiptImageFormats = ['image/jpeg', 'image/png', 'image/webp'] as const;

export function isAttachmentImage(type: string | undefined) {
  return type === 'image/jpeg' || type === 'image/png' || type === 'image/webp';
}

export type Attachment = {
  id: string;
  title: string;
} & (
  | { source: 'draft'; file: File; onRemove: () => void; onReplace: () => void }
  | { source: 'saved'; downloadPath: string; mimeType?: string }
);

export type AttachmentGroup = {
  id: string;
  title?: string;
  items: readonly Attachment[];
};
