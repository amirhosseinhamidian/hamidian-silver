import { Skeleton } from '@/components/ui/skeleton';

export default function LoadingCampaigns() {
  return (
    <main className="admin-container min-w-0 space-y-5 py-5" aria-busy="true">
      <span className="sr-only" role="status">
        در حال بارگذاری فعالیت‌ها
      </span>
      <Skeleton className="h-7 w-48 max-w-full" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-64 w-full" />
    </main>
  );
}
