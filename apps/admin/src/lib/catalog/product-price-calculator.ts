import { parseAdminWholeToman, toAsciiDigits } from '@/lib/presentation/formatters';

const maxToman = BigInt(2_147_483_647);

export function calculateProductPrice(weight: string, rate: string) {
  const grams = toAsciiDigits(weight.trim()).replace('٫', '.');
  const rateToman = parseAdminWholeToman(rate);
  const errors = {
    weight:
      grams && !/^\d{1,7}(?:\.\d{1,3})?$/u.test(grams)
        ? 'وزن را به گرم و با حداکثر سه رقم اعشار وارد کنید.'
        : undefined,
    rate:
      rate.trim() && rateToman === null
        ? 'نرخ هر گرم باید عدد صحیح و نامنفی به تومان باشد.'
        : undefined,
  };
  if (!grams || rateToman === null || errors.weight) return { errors };

  const [whole, fraction = ''] = grams.split('.');
  const thousandths = BigInt(whole) * BigInt(1_000) + BigInt(fraction.padEnd(3, '0'));
  const rounded = (thousandths * BigInt(rateToman) + BigInt(500)) / BigInt(1_000);
  if (rounded > maxToman) return { errors, overflow: 'نتیجه از سقف قابل ثبت قیمت بیشتر است.' };
  return { errors, amount: Number(rounded) };
}
