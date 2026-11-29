import { Skeleton } from '@/components/ui/skeleton';

export default function LoadingLoyaltyReport() {
  return (
    <main
      className="admin-container space-y-6 py-6 sm:space-y-8 sm:py-8"
      aria-busy="true"
      aria-label="در حال دریافت گزارش وفاداری"
    >
      <Skeleton className="h-16" />
      <Skeleton className="h-24 rounded-xl" />
      <div className="grid gap-4 sm:grid-cols-2 min-[88rem]:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-28 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-5 min-[88rem]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
      <Skeleton className="h-72 rounded-xl" />
    </main>
  );
}
