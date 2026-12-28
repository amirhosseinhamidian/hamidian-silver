/**
 * Shared locale utilities that are presentation-agnostic may be exported from
 * this package. Storefront and Admin design tokens/components must stay inside
 * their respective applications.
 */
export {
  cityOptionsFor,
  IRAN_PROVINCES,
  PROVINCE_OPTIONS,
  type IranProvince,
} from './iran-locations';

const ONES = [
  '',
  'یک',
  'دو',
  'سه',
  'چهار',
  'پنج',
  'شش',
  'هفت',
  'هشت',
  'نه',
  'ده',
  'یازده',
  'دوازده',
  'سیزده',
  'چهارده',
  'پانزده',
  'شانزده',
  'هفده',
  'هجده',
  'نوزده',
] as const;
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'] as const;
const HUNDREDS = [
  '',
  'صد',
  'دویست',
  'سیصد',
  'چهارصد',
  'پانصد',
  'ششصد',
  'هفتصد',
  'هشتصد',
  'نهصد',
] as const;
const SCALES = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون'] as const;

function joinWords(parts: readonly string[]): string {
  return parts.filter(Boolean).join(' و ');
}

function threeDigitWords(value: number): string {
  const hundred = Math.floor(value / 100);
  const remainder = value % 100;
  if (remainder < 20) return joinWords([HUNDREDS[hundred] ?? '', ONES[remainder] ?? '']);
  return joinWords([
    HUNDREDS[hundred] ?? '',
    TENS[Math.floor(remainder / 10)] ?? '',
    ONES[remainder % 10] ?? '',
  ]);
}

export function persianIntegerToWords(value: number): string | null {
  if (!Number.isSafeInteger(value) || value < 0 || value >= 1_000_000_000_000_000) return null;
  if (value === 0) return 'صفر';

  const groups: string[] = [];
  let remaining = value;
  let scaleIndex = 0;
  while (remaining > 0) {
    const group = remaining % 1000;
    if (group) {
      const scale = SCALES[scaleIndex] ?? '';
      groups.unshift([threeDigitWords(group), scale].filter(Boolean).join(' '));
    }
    remaining = Math.floor(remaining / 1000);
    scaleIndex += 1;
  }
  return joinWords(groups);
}
