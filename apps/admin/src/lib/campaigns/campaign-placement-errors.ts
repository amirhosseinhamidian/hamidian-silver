import type { components } from '@hamidian/contracts';
import { campaignError, campaignMessage } from './campaign-api-errors';
import { toAsciiDigits } from '@/lib/presentation/formatters';

type Placement = components['schemas']['CampaignPlacementDraftDto'];
type Slot = Placement['slot'];
export type PlacementErrors = Record<string, string>;

const dateMessage = 'زمان جایگاه باید داخل بازهٔ کمپین باشد و پایان پس از آغاز قرار بگیرد.';
const imageMessage = 'برای اسلایدر صفحهٔ نخست، تصویر دسکتاپ را انتخاب کنید.';

export function validatePlacementFields(
  form: HTMLFormElement,
  slots: readonly Slot[],
  range: { startsTehran: string; endsTehran: string },
  hasDesktopImage: boolean,
): PlacementErrors {
  const errors: PlacementErrors = {};
  const fields = new FormData(form);
  for (const slot of slots) {
    const start = String(fields.get(`start-${slot}`) || range.startsTehran);
    const end = String(fields.get(`end-${slot}`) || range.endsTehran);
    const priority = toAsciiDigits(String(fields.get(`priority-${slot}`) ?? '')).trim();
    if (priority && (!/^\d+$/.test(priority) || Number(priority) > 100)) {
      errors[`priority-${slot}`] = 'اولویت باید عدد صحیحی از ۰ تا ۱۰۰ باشد.';
    }
    if (start < range.startsTehran) errors[`start-${slot}`] = dateMessage;
    if (end > range.endsTehran || start >= end) errors[`end-${slot}`] = dateMessage;
    if (slot === 'HOME_HERO' && !hasDesktopImage) errors['HOME_HERO-media'] = imageMessage;
  }
  for (const field of form.querySelectorAll<HTMLInputElement>(
    '[data-placement-slot] input:invalid',
  )) {
    if (field.id) errors[field.id] = inputIssue(field);
  }
  return errors;
}

function inputIssue(input: HTMLInputElement): string {
  if (input.validity.rangeOverflow || input.validity.rangeUnderflow)
    return 'عدد را در بازهٔ مجاز این فیلد وارد کنید.';
  if (input.validity.patternMismatch) return 'مقدار را با قالب مشخص‌شده وارد کنید.';
  if (input.validity.valueMissing) return 'تکمیل این فیلد الزامی است.';
  return 'مقدار این فیلد معتبر نیست.';
}

const serverFields: Record<string, (slot: Slot) => string> = {
  'Banner times must be within the campaign window.': (slot) => `end-${slot}`,
  'Choose a desktop image for the main homepage slide.': (slot) => `${slot}-media`,
  'Choose supported media with alternative text and a static fallback for GIFs.': (slot) =>
    `${slot}-stillMedia`,
  'Select a published banner target.': (slot) => `${slot}-target`,
  'Use a text color that contrasts with the campaign placement.': (slot) => `${slot}-textColor`,
  'Choose either theme colors or custom placement colors.': (slot) => `${slot}-backgroundColor`,
  'Supply both the banner link and its label.': (slot) => `${slot}-ctaLabel`,
  'Choose a public storefront path.': (slot) => `${slot}-ctaPath`,
};

const dtoFields: Record<string, (slot: Slot) => string> = {
  priority: (slot) => `priority-${slot}`,
  startsTehran: (slot) => `start-${slot}`,
  endsTehran: (slot) => `end-${slot}`,
  targetSlug: (slot) => `${slot}-target`,
  mediaId: (slot) => `${slot}-media`,
  mobileMediaId: (slot) => `${slot}-mobileMedia`,
  stillMediaId: (slot) => `${slot}-stillMedia`,
  desktopHeight: () => 'countdown-desktop-height',
  mobileHeight: () => 'countdown-mobile-height',
  navigationEffect: () => 'navigation-effect',
};

export async function readPlacementErrors(response: Response, placements: readonly Placement[]) {
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as {
    error?: { message?: string; details?: { placementSlot?: Slot } };
  } | null;
  const errors: PlacementErrors = {};
  const message = body?.error?.message;
  const slot = body?.error?.details?.placementSlot;
  if (response.status === 400 && typeof message === 'string') {
    if (
      slot &&
      placements.some((placement) => placement.slot === slot) &&
      Object.hasOwn(serverFields, message)
    ) {
      errors[serverFields[message](slot)] = campaignMessage(message, 'مقدار این فیلد معتبر نیست.');
    }
    for (const match of message.matchAll(
      /placements\.(\d+)\.(?:appearance\.)?(?:display\.)?([\w]+)/g,
    )) {
      const indexedSlot = placements[Number(match[1])]?.slot;
      if (!indexedSlot) continue;
      const property = match[2];
      const field = Object.hasOwn(dtoFields, property)
        ? dtoFields[property](indexedSlot)
        : `${indexedSlot}-${property}`;
      errors[field] = 'مقدار این فیلد معتبر نیست. قالب یا بازهٔ مجاز آن را بررسی کنید.';
    }
  }
  return { errors, message: await campaignError(response) };
}

export function focusPlacementError(form: HTMLFormElement, errors: PlacementErrors) {
  window.requestAnimationFrame(() => {
    const control = Array.from(
      form.querySelectorAll<HTMLElement>('[id], [data-calendar-field]'),
    ).find(
      (element) =>
        Object.hasOwn(errors, element.id) ||
        Object.hasOwn(errors, element.dataset.calendarField ?? ''),
    );
    if (!control) return;
    for (
      let details = control.closest('details');
      details;
      details = details.parentElement?.closest('details') ?? null
    ) {
      details.open = true;
    }
    control.scrollIntoView({ block: 'center' });
    (control.matches('input, button, select, textarea, [tabindex]')
      ? control
      : control.querySelector<HTMLElement>('input,button,[tabindex]')
    )?.focus({ preventScroll: true });
  });
}
