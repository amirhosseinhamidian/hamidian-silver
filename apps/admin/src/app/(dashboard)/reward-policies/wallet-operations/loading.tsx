import { Skeleton } from '@/components/ui/skeleton';

export default function LoadingWalletOperations() {
  return (
    <main
      className="admin-container space-y-5 py-6 sm:space-y-6 sm:py-8"
      aria-busy="true"
      aria-label="در حال دریافت اطلاعات کیف پول"
    >
      <Skeleton className="h-16" />
      <div className="grid gap-3 min-[27rem]:grid-cols-2 md:grid-cols-3 min-[90rem]:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-32 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-40 rounded-xl" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2.6fr)_minmax(16rem,1fr)]">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    </main>
  );
}
