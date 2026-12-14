import {
  GiftOptionGroup,
  GiftRecipientAttribute,
  type GiftOptionSettingDto,
} from './dto/gift-finder-settings.dto';

export function giftOptionKey({ group, value }: Pick<GiftOptionSettingDto, 'group' | 'value'>) {
  return group + ':' + value;
}

export const giftOptionSettings = (options: readonly GiftOptionSettingDto[]) =>
  new Map(options.map((option) => [giftOptionKey(option), option]));

const preferenceGroups = new Map<string, GiftOptionGroup>([
  [GiftRecipientAttribute.CURRENT, GiftOptionGroup.RECIPIENT],
  [GiftRecipientAttribute.LEGACY, GiftOptionGroup.RECIPIENT],
  ['gift-occasion', GiftOptionGroup.OCCASION],
  ['gift-style', GiftOptionGroup.STYLE],
]);

export const isGiftPreferenceAttribute = (code: string) => preferenceGroups.has(code);

export function giftPreferenceSettingKey(code: string, value: string): string | undefined {
  const group = preferenceGroups.get(code);
  if (!group) return undefined;
  return giftOptionKey({
    group,
    value: code === GiftRecipientAttribute.CURRENT ? 'recipient:' + value : value,
  });
}

export function giftCategoryEnabled(
  settings: ReadonlyMap<string, GiftOptionSettingDto>,
  categoryId: string,
): boolean {
  return (
    settings.get(giftOptionKey({ group: GiftOptionGroup.CATEGORY, value: categoryId }))?.enabled !==
    false
  );
}
