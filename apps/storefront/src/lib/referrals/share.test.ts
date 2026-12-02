import encodeQR from 'qr';
import decodeQR from 'qr/decode.js';
import { expect, it } from 'vitest';
import { readReferralQr, referralInviteText, referralInviteUrl } from './share';

const origin = 'https://shop.example';
const code = 'AB7X9K2M';
const link = `${origin}/?ref=${code}`;

it('encodes the complete HTTPS invitation and reads it back', () => {
  expect(referralInviteUrl(code, origin)).toBe(link);
  const matrix = encodeQR(link, 'raw', { border: 4, scale: 6 });
  const pixels = Uint8Array.from(
    matrix.flatMap((row) => row.flatMap((dark) => (dark ? [0, 0, 0, 255] : [255, 255, 255, 255]))),
  );
  const decoded = decodeQR({ width: matrix[0].length, height: matrix.length, data: pixels });
  expect(readReferralQr(decoded, origin)).toBe(code);
});

it('shares the approved message with the current account code and home link', () => {
  expect(referralInviteText(code, link).split('\n')).toEqual([
    'سلام! دوست داشتم گالری نقره حمیدیان رو بهت معرفی کنم. امیدوارم از دیدن مجموعه‌هاش لذت ببری.',
    `کد دعوت من: ${code}`,
    'لینک دعوت:',
    link,
  ]);
});

it.each([
  'https://other.example/account/referrals#code=AB7X9K2M',
  'http://shop.example/account/referrals#code=AB7X9K2M',
  'https://shop.example/account#code=AB7X9K2M',
  'https://shop.example/account/referrals?next=/external#code=AB7X9K2M',
  'https://shop.example/account/referrals#code=AB7X9K2M&code=R4KP6X3T',
  'https://user@shop.example/account/referrals#code=AB7X9K2M',
  'https://shop.example/account/referrals#code=AB7X9',
  'https://other.example/?ref=AB7X9K2M',
  'http://shop.example/?ref=AB7X9K2M',
  'https://shop.example/?ref=AB7X9K2M&ref=R4KP6X3T',
  'https://shop.example/?ref=AB7X9K2M&next=/external',
  'https://shop.example/?ref=AB7X9K2M#external',
  'AB7X9K2M',
])('rejects a QR outside the trusted invitation format (%s)', (value) => {
  expect(readReferralQr(value, origin)).toBeNull();
});

it('retains support for QR codes containing older invitation links', () => {
  const legacy = 'aBcDEFGHIjKLMNOPQR-STU_X';
  expect(readReferralQr(`${origin}/account/referrals#code=${legacy}`, origin)).toBe(legacy);
});
