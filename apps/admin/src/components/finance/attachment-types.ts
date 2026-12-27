export const attachmentFormats = {
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'application/pdf': 'PDF',
} as const;

export type AttachmentFormat = keyof typeof attachmentFormats;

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
