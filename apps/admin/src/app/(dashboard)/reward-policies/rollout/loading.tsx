import { Skeleton } from '@/components/ui/skeleton';

export default function ClubOperationsLoading() {
  return (
    <main className="admin-container space-y-6 py-6 sm:space-y-8 sm:py-8" aria-busy="true">
      <p role="status" className="sr-only">
        در حال دریافت مرکز عملیات باشگاه
      </p>
      <Skeleton className="h-20 rounded-xl" />
      <div className="grid gap-4 min-[27rem]:grid-cols-2 md:grid-cols-3 min-[90rem]:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-32 rounded-xl" />
        ))}
      </div>
      <div className="grid items-start gap-6 min-[90rem]:grid-cols-[minmax(0,2.65fr)_minmax(17rem,1fr)]">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </main>
  );
}
