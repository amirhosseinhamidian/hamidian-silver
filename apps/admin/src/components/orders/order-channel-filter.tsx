'use client';

import { useRouter } from 'next/navigation';
import { Select } from '@/components/ui/select';
import { orderChannelLabels, type AdminOrderChannelFilter } from '@/lib/orders/orders-model';

const options = [
  { value: 'all', label: 'همهٔ کانال‌ها' },
  { value: 'SOCIAL', label: 'همهٔ شبکه‌های اجتماعی' },
  ...Object.entries(orderChannelLabels).map(([value, label]) => ({ value, label })),
];

export function OrderChannelFilter({ channel }: { channel?: AdminOrderChannelFilter }) {
  const router = useRouter();
  return (
    <div className="mt-4 max-w-xs">
      <Select
        aria-label="کانال سفارش"
        value={channel ?? 'all'}
        options={options}
        onValueChange={(value) =>
          router.push(value === 'all' ? '/orders' : `/orders?channel=${encodeURIComponent(value)}`)
        }
      />
    </div>
  );
}
