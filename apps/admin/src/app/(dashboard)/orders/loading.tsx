import { Skeleton } from '@/components/ui/skeleton';

export default function OrdersLoading() {
  return (
    <main
      className="admin-container space-y-4 py-6 sm:py-8"
      role="status"
      aria-label="در حال بارگذاری سفارش‌ها"
    >
      <Skeleton className="h-8 w-36" />
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-11" />
        ))}
      </div>
      <Skeleton className="h-28" />
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-16" />
      ))}
    </main>
  );
}
