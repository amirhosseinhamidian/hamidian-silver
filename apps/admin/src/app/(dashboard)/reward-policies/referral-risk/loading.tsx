import { Skeleton } from '@/components/ui/skeleton';

export default function LoadingReferralRisk() {
  return (
    <main
      className="admin-container space-y-6 py-6 sm:space-y-8 sm:py-8 lg:py-10"
      aria-busy="true"
      aria-label="در حال بارگذاری بررسی ریسک معرفی"
    >
      <Skeleton className="h-16" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-28 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-12" />
      <div className="grid gap-6 min-[1400px]:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
        <Skeleton className="h-80 rounded-lg" />
        <Skeleton className="h-96 rounded-lg" />
      </div>
    </main>
  );
}
