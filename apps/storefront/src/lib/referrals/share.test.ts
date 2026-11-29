import encodeQR from 'qr';
import decodeQR from 'qr/decode.js';
import { expect, it } from 'vitest';
import { readReferralQr, referralInviteText, referralInviteUrl } from './share';

const origin = 'https://shop.example';
const code = 'AB7X9K2M';
const link = `${origin}/account/referrals#code=${code}`;

it('encodes the complete HTTPS invitation and reads it back', () => {
  expect(referralInviteUrl(code, origin)).toBe(link);
  const matrix = encodeQR(link, 'raw', { border: 4, scale: 6 });
  const pixels = Uint8Array.from(
    matrix.flatMap((row) => row.flatMap((dark) => (dark ? [0, 0, 0, 255] : [255, 255, 255, 255]))),
  );
  const decoded = decodeQR({ width: matrix[0].length, height: matrix.length, data: pixels });
  expect(readReferralQr(decoded, origin)).toBe(code);
  expect(referralInviteText(code, link)).toContain(code);
  expect(referralInviteText(code, link)).toContain(link);
});

it.each([
  'https://other.example/account/referrals#code=AB7X9K2M',
  'http://shop.example/account/referrals#code=AB7X9K2M',
  'https://shop.example/account#code=AB7X9K2M',
  'https://shop.example/account/referrals?next=/external#code=AB7X9K2M',
  'https://shop.example/account/referrals#code=AB7X9K2M&code=R4KP6X3T',
  'https://user@shop.example/account/referrals#code=AB7X9K2M',
  'https://shop.example/account/referrals#code=AB7X9',
  'AB7X9K2M',
])('rejects a QR outside the trusted invitation format (%s)', (value) => {
  expect(readReferralQr(value, origin)).toBeNull();
});

it('retains support for QR codes containing older invitation links', () => {
  const legacy = 'aBcDEFGHIjKLMNOPQR-STU_X';
  expect(readReferralQr(referralInviteUrl(legacy, origin), origin)).toBe(legacy);
});
