import { Skeleton } from '@/components/ui/skeleton';

export default function LoadingPolicySimulator() {
  return (
    <main
      className="admin-container space-y-5 py-6 sm:py-8 lg:py-10"
      aria-busy="true"
      aria-label="در حال دریافت شبیه‌ساز مشترک"
    >
      <Skeleton className="h-20" />
      <Skeleton className="h-10 max-w-80 rounded-lg" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(17rem,1fr)]">
        <Skeleton className="h-96 rounded-xl" />
        <Skeleton className="h-56 rounded-xl" />
      </div>
    </main>
  );
}
