import { BadRequestException } from '@nestjs/common';
import type { FestivalThemeDto, FestivalThemePresetDto } from './dto/festival-design.dto';
import type { FestivalThemeContrastIssueDto } from './dto/festival-theme-library.dto';

export const festivalThemePresets: FestivalThemePresetDto[] = [
  {
    name: 'بلک فرایدی',
    theme: {
      background: '#15131a',
      surface: '#24202c',
      foreground: '#f8f5fb',
      accent: '#e3abd1',
      gradient: '#2e243d',
      decoration: 'LINES',
      motion: 'STILL',
    },
  },
  {
    name: 'یلدا',
    theme: {
      background: '#fff3f5',
      surface: '#ffffff',
      foreground: '#37111a',
      accent: '#871d3f',
      gradient: '#f3d5dc',
      decoration: 'DOTS',
      motion: 'STILL',
    },
  },
  {
    name: 'نوروز',
    theme: {
      background: '#eff7ed',
      surface: '#ffffff',
      foreground: '#16372c',
      accent: '#215342',
      gradient: '#d6e9db',
      decoration: 'DOTS',
      motion: 'STILL',
    },
  },
  {
    name: 'مناسبت ویژه',
    theme: {
      background: '#f6f3ee',
      surface: '#ffffff',
      foreground: '#2a2021',
      accent: '#69453f',
      gradient: '#f0e2df',
      decoration: 'NONE',
      motion: 'STILL',
    },
  },
];

function rgb(color: string) {
  return [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16) / 255);
}

function luminance(channels: number[]) {
  const [red, green, blue] = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function brightness(color: string) {
  return luminance(rgb(color));
}

export function contrast(first: string, second: string) {
  const a = brightness(first) + 0.05;
  const b = brightness(second) + 0.05;
  return Math.max(a, b) / Math.min(a, b);
}

export function hasGradientContrast(text: string, start: string, end: string) {
  return (
    contrast(text, start) >= 4.5 &&
    contrast(text, end) >= 4.5 &&
    brightness(text) > brightness(start) === brightness(text) > brightness(end)
  );
}

function festivalGradientContrast(text: string, start: string, end: string) {
  if (!hasGradientContrast(text, start, end)) return false;
  const textLuminance = brightness(text);
  // Linear sRGB channels give convex luminance. For light text the closest fill
  // is an endpoint. For dark text it can also be the minimum inside the gradient.
  if (textLuminance >= brightness(start) || start === end) return true;
  const from = rgb(start);
  const to = rgb(end);
  const at = (position: number) =>
    luminance(from.map((channel, index) => channel + (to[index] - channel) * position));
  let low = 0;
  let high = 1;
  for (let iteration = 0; iteration < 26; iteration += 1) {
    const left = (2 * low + high) / 3;
    const right = (low + 2 * high) / 3;
    if (at(left) < at(right)) high = right;
    else low = left;
  }
  return (at((low + high) / 2) + 0.05) / (textLuminance + 0.05) >= 4.5;
}

type ContrastArea = FestivalThemeContrastIssueDto['area'];

export function festivalThemeContrastIssues({
  foreground,
  background,
  surface,
  gradient,
  accent,
  card,
}: FestivalThemeDto): FestivalThemeContrastIssueDto[] {
  const issues: FestivalThemeContrastIssueDto[] = [];
  if (
    contrast(foreground, surface) < 4.5 ||
    !festivalGradientContrast(foreground, background, gradient ?? background)
  )
    issues.push({ area: 'PAGE_TEXT', severity: 'BLOCKER' });

  const cardSurface = card?.surface ?? surface;
  const textColors = [
    ['CARD_TEXT', foreground],
    ['DISCOUNT_BADGE', card?.discount ?? foreground],
    ['FESTIVAL_BADGE', card?.tag ?? foreground],
    ['PRICE', card?.price ?? foreground],
    ['CARD_ACTION', card?.action ?? foreground],
  ] as const;
  for (const [area, color] of textColors) {
    if (contrast(color, cardSurface) < 4.5) issues.push({ area, severity: 'BLOCKER' });
  }
  if (contrast(card?.quota ?? foreground, cardSurface) < 3)
    issues.push({ area: 'QUOTA', severity: 'BLOCKER' });

  if (card?.border && contrast(card.border, cardSurface) < 3)
    issues.push({ area: 'CARD_BORDER', severity: 'WARNING' });
  const action = card?.action ?? foreground;
  if (card?.hoverEmphasis !== false && contrast(action, card?.border ?? accent) < 1.5)
    issues.push({ area: 'HOVER_BORDER', severity: 'WARNING' });
  return issues;
}

const contrastErrors: Partial<Record<ContrastArea, string>> = {
  PAGE_TEXT: 'Use a text color that contrasts with all festival backgrounds.',
  QUOTA: 'Use a quota color that contrasts with the festival card.',
};

export function checkFestivalTheme(theme: FestivalThemeDto) {
  const invalid = festivalThemeContrastIssues(theme).find(({ severity }) => severity === 'BLOCKER');
  if (invalid) {
    throw new BadRequestException(
      contrastErrors[invalid.area] ?? 'Use readable text, badges and buttons on the festival card.',
    );
  }
}
