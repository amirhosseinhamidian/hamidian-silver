import { Skeleton } from '@/components/ui/skeleton';

export default function CustomerClubLoading() {
  return (
    <main className="admin-container space-y-4 py-5 sm:py-7" aria-busy="true">
      <p role="status" className="sr-only">
        در حال دریافت داشبورد باشگاه مشتریان
      </p>
      <Skeleton className="h-16 rounded-xl" />
      <div className="grid gap-3 min-[26.25rem]:grid-cols-2 md:grid-cols-3 min-[87.5rem]:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-36 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.65fr)]">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl sm:col-span-2 xl:col-span-1" />
      </div>
      <Skeleton className="h-36 rounded-xl" />
    </main>
  );
}
