import { expect, it } from 'vitest';

import { sidebarOccasionsForDate } from './sidebar-occasions';

function titles(date: string) {
  return sidebarOccasionsForDate(new Date(date)).map(({ title }) => title);
}

it('shows all occasions that share the same Tehran calendar day', () => {
  const occasions = titles('2026-11-29T20:30:00Z');
  expect(occasions).toContain('روز مادر و روز زن در ایران');
  expect(occasions).toContain('سایبر ماندی');
  expect(titles('2026-12-31T08:00:00Z')).toEqual(['شب سال نو میلادی', 'گاهنبار میدیارم']);
  expect(titles('2027-01-01T08:00:00Z')).toContain('آغاز سال نو میلادی');
});

it('schedules Black Friday after Thanksgiving, including in a five-Friday November', () => {
  expect(titles('2024-11-22T08:00:00Z')).not.toContain('بلک فرایدی');
  expect(titles('2024-11-29T08:00:00Z')).toContain('بلک فرایدی');
  expect(titles('2024-12-02T08:00:00Z')).toContain('سایبر ماندی');
});

it('uses the evening before the last Wednesday for Chaharshanbe Suri', () => {
  expect(titles('2026-03-17T08:00:00Z')).toContain('چهارشنبه‌سوری');
  expect(titles('2026-03-18T08:00:00Z')).not.toContain('چهارشنبه‌سوری');
});

it('distinguishes Iranian and international girl and boy days', () => {
  expect(titles('2027-04-08T08:00:00Z')).toContain('روز دختر در ایران');
  expect(titles('2027-12-09T08:00:00Z')).toContain('روز پسر در ایران');
  expect(titles('2027-10-11T08:00:00Z')).toContain('روز جهانی دختر');
  expect(titles('2027-05-16T08:00:00Z')).toContain('روز بین‌المللی پسر');
});

it('leaves the eight excluded lunar observances out of the calendar', () => {
  const excluded = /رمضان|قدر|عید فطر|عید قربان|عید غدیر|نیمهٔ شعبان|تاسوعا|عاشورا|اربعین/;
  const yearStart = Date.UTC(2026, 2, 21, 12);
  for (let day = 0; day < 366; day++) {
    expect(titles(new Date(yearStart + day * 86_400_000).toISOString()).join(' ')).not.toMatch(
      excluded,
    );
  }
});
