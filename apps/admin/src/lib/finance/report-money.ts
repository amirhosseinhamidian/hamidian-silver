const exact = new Intl.NumberFormat('fa-IR');
const compact = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 });

export const toman = (value: string | bigint) => `${exact.format(BigInt(value))} تومان`;
export const millions = (value: bigint) => `${compact.format(Number(value) / 1e6)} میلیون تومان`;
