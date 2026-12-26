import { isCampaignId } from '@/lib/campaigns/campaign-model';
import { loadFestivalAnalytics } from '@/lib/growth/growth-data';
import { festivalReportCsv, parseFestivalFilters } from '@/lib/growth/festival-report';

const privateResponse = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isCampaignId(id)) return new Response(null, { status: 404, headers: privateResponse });

  const search = new URL(request.url).searchParams;
  const filters = parseFestivalFilters(Object.fromEntries(search));
  const daily = search.get('daily') === '1';
  const { report, status } = await loadFestivalAnalytics(id, {
    ...filters,
    compare: undefined,
    page: 1,
    section: daily ? 'products' : filters.section,
    limit: daily ? 1 : 500,
  });
  if (!report)
    return new Response(null, { status: status >= 400 ? status : 502, headers: privateResponse });
  if (!daily && report.hasMore)
    return new Response(
      'بیش از ۵۰۰ ردیف با این فیلترها پیدا شد. بازه یا فیلتر گزارش را محدود کنید.',
      {
        status: 422,
        headers: { ...privateResponse, 'Content-Type': 'text/plain; charset=utf-8' },
      },
    );

  return new Response(festivalReportCsv(report, filters, daily), {
    headers: {
      ...privateResponse,
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="festival-${daily ? 'daily' : filters.section}.csv"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
