import { Skeleton } from '@/components/ui/skeleton';

export default function LoadingIssuanceQueue() {
  return (
    <main
      className="admin-container space-y-6 py-6 sm:space-y-8 sm:py-8"
      aria-busy="true"
      aria-label="در حال دریافت صف صدور پاداش"
    >
      <Skeleton className="h-16" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-12 rounded-xl" />
      <Skeleton className="h-72 rounded-xl" />
      <Skeleton className="h-48 rounded-xl" />
    </main>
  );
}
