import type { Prisma } from '../../generated/prisma/client';
import type { CampaignRevisionChangeDto } from './dto/campaign.dto';

type Snapshot = Prisma.JsonObject;
const numberFormat = new Intl.NumberFormat('fa-IR');
const dateFormat = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Tehran',
});
const statuses: Record<string, string> = {
  DRAFT: 'پیش‌نویس',
  APPROVED: 'تأییدشده',
  SCHEDULED: 'زمان‌بندی‌شده',
  ACTIVE: 'فعال',
  PAUSED: 'متوقف',
  ENDED: 'پایان‌یافته',
};

const text = (value: Prisma.JsonValue | undefined) =>
  typeof value === 'string' ? value || 'خالی' : null;
const date = (value: Prisma.JsonValue | undefined) => {
  if (value === null) return 'ثبت نشده';
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? dateFormat.format(new Date(value))
    : null;
};
const money = (value: Prisma.JsonValue | undefined) =>
  typeof value === 'number' ? `${numberFormat.format(value)} تومان` : null;
const count = (value: Prisma.JsonValue | undefined) =>
  Array.isArray(value) ? numberFormat.format(value.length) : null;
const status = (value: Prisma.JsonValue | undefined) =>
  typeof value === 'string' && Object.hasOwn(statuses, value) ? statuses[value] : null;
const fields = [
  ['نام', 'name', text],
  ['هدف', 'goal', text],
  ['توضیحات یا پیام', 'message', text],
  ['وضعیت', 'status', status],
  ['زمان آغاز', 'startsAt', date],
  ['زمان پایان', 'endsAt', date],
  ['زمان بایگانی', 'archivedAt', date],
  ['سقف بودجه', 'budgetToman', money],
  ['هزینهٔ برنامه‌ریزی‌شدهٔ کانال', 'plannedChannelCostToman', money],
  ['کمینهٔ خرید', 'minSubtotalToman', money],
  ['سقف تخفیف هر سفارش', 'maxDiscountToman', money],
  ['تعداد محصولات انتخابی', 'productIds', count],
  ['تعداد دسته‌های انتخابی', 'categoryIds', count],
] as const;

export function readCampaignSnapshot(value: Prisma.JsonValue | undefined): Snapshot {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

const relationships = {
  salesFestivalId: 'جشنوارهٔ مالک فروش',
  relatedFestivalId: 'جشنوارهٔ مرتبط',
  relatedSalesCampaignId: 'کمپین فروش مرتبط',
} as const;

export function campaignRevisionChanges(
  action: string,
  snapshot: Snapshot,
  revisions: { action: string; snapshot: Prisma.JsonValue }[],
) {
  const relevant = revisions
    .filter(({ action: previousAction }) =>
      action === 'PROMOTION_EDIT' ? previousAction === action : previousAction !== 'PROMOTION_EDIT',
    )
    .map(({ snapshot }) => readCampaignSnapshot(snapshot));
  const previousValues = relevant.map((row) => ({
    ...row,
    ...readCampaignSnapshot(row.presentation),
  }));
  const currentValues = { ...snapshot, ...readCampaignSnapshot(snapshot.presentation) };
  const explicit = Array.isArray(snapshot.changes)
    ? snapshot.changes.map(readCampaignSnapshot)
    : [];
  const changes = fields.flatMap<CampaignRevisionChangeDto>(([label, key, format]) => {
    const change = explicit.find(({ field }) => field === key);
    const baseline = previousValues.find((row) => Object.hasOwn(row, key))?.[key];
    const previousValue = key === 'status' ? (snapshot.previousStatus ?? baseline) : baseline;
    const before = format(change ? change.before : previousValue);
    const after = format(change ? change.after : currentValues[key]);
    return before !== null && after !== null && before !== after ? [{ label, before, after }] : [];
  });
  if (action === 'EDIT_RELATIONSHIPS') {
    for (const [key, label] of Object.entries(relationships)) {
      const before = previousValues.find((row) => Object.hasOwn(row, key))?.[key];
      const after = snapshot[key];
      if (before === undefined || after === undefined || before === after) continue;
      changes.push({
        label,
        before: before ? 'ارتباط قبلی' : 'بدون ارتباط',
        after: after ? 'ارتباط تازه' : 'بدون ارتباط',
      });
    }
  }
  if (action === 'LANDING_EDIT' || action === 'PUBLICATION_RESTORE') {
    const before = text(
      readCampaignSnapshot(relevant.find(({ landing }) => landing)?.landing).title,
    );
    const after = text(readCampaignSnapshot(snapshot.landing).title);
    if (after && after !== before)
      changes.push({ label: 'عنوان لندینگ', before: before ?? 'عنوان قبلی در دسترس نیست', after });
  }
  if (action === 'SALES_PAGE_EDIT') {
    const previous = readCampaignSnapshot(snapshot.previousSalesPage);
    const page = readCampaignSnapshot(snapshot.salesPage);
    for (const [key, label] of [
      ['title', 'عنوان صفحهٔ عمومی'],
      ['slug', 'نشانی صفحهٔ عمومی'],
    ] as const) {
      const before = text(previous[key]) ?? 'ثبت نشده';
      const after = text(page[key]) ?? 'ثبت نشده';
      if (before !== after) changes.push({ label, before, after });
    }
  }
  if (action === 'FESTIVAL_EDIT' || action === 'FESTIVAL_RESTORE') {
    const olderDesign = relevant
      .map(({ design, landing }) => design ?? readCampaignSnapshot(landing).design)
      .find((design) => design !== undefined);
    const before = count(readCampaignSnapshot(olderDesign).sections);
    const after = count(readCampaignSnapshot(snapshot.design).sections);
    if (before !== null && after !== null && before !== after)
      changes.push({ label: 'تعداد بخش‌های طرح', before, after });
  }
  return changes;
}
