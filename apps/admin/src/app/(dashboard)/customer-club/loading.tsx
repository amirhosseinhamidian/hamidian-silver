import { Skeleton } from '@/components/ui/skeleton';

export default function CustomerClubLoading() {
  return (
    <main className="admin-container space-y-5 py-6 sm:py-8 lg:py-10" aria-busy="true">
      <p role="status" className="sr-only">
        در حال دریافت داشبورد باشگاه مشتریان
      </p>
      <Skeleton className="h-36 rounded-2xl" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </main>
  );
}
