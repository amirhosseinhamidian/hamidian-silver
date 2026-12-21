import { describe, expect, it } from 'vitest';
import { dailyPurchaseCopy } from './daily-purchase-copy';
import type { PurchaseGroup } from './operations-reports-model';

describe('daily purchase copy', () => {
  it('keeps quantities tied to real order numbers and copies only the selected supplier groups', () => {
    const group: PurchaseGroup = {
      key: 'supplier',
      name: 'تأمین نمونه',
      items: [
        {
          key: 'item',
          name: 'انگشتر',
          size: '۶۲',
          variant: '۶۲',
          plating: 'RHODIUM',
          imageUrl: 'https://media.test/example.jpg',
          quantity: 5,
          orders: [
            {
              orderId: 'internal-first',
              orderNumber: 'GH-101',
              quantity: 2,
              dueDay: '2026-12-23',
              urgent: false,
            },
            {
              orderId: 'internal-next',
              orderNumber: 'GH-102',
              quantity: 3,
              dueDay: null,
              urgent: true,
            },
          ],
        },
      ],
    };
    const other: PurchaseGroup = { key: 'unassigned', name: 'بدون تأمین‌کننده', items: [] };
    const text = dailyPurchaseCopy([group], '۱۴۰۵/۱۰/۰۲');
    expect(text).toContain('انگشتر · ۶۲ · آبکاری رودیوم — ۵ عدد');
    expect(text).toContain('GH-101 (۲ عدد، ۱۴۰۵/۱۰/۰۲)، GH-102 (۳ عدد، بدون موعد)');
    expect(text).not.toMatch(/internal-|https:|بدون تأمین‌کننده/);
    expect(dailyPurchaseCopy([group, other], 'امروز')).toContain('بدون تأمین‌کننده');
  });
});
