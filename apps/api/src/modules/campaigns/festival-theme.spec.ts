import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { FestivalThemeDto } from './dto/festival-design.dto';
import {
  checkFestivalTheme,
  festivalThemeContrastIssues,
  festivalThemePresets,
  hasGradientContrast,
} from './festival-theme';

const theme = festivalThemePresets[0].theme;

describe('festival card theme', () => {
  it('validates optional card overrides alongside existing themes', () => {
    expect(() => checkFestivalTheme(theme)).not.toThrow();
    const custom = plainToInstance(FestivalThemeDto, {
      ...theme,
      card: { surface: '#21162d', action: '#e3abd1', density: 'COMPACT', hoverEmphasis: false },
    });
    expect(validateSync(custom, { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);
    expect(() => checkFestivalTheme(custom)).not.toThrow();
  });

  it('rejects unsupported style keys and values in the nested DTO', () => {
    const custom = plainToInstance(FestivalThemeDto, {
      ...theme,
      card: { action: 'var(--custom)', shadow: 'HEAVY', animation: 'spin' },
    });
    const errors = validateSync(custom, { whitelist: true, forbidNonWhitelisted: true });
    expect(
      errors.find(({ property }) => property === 'card')?.children?.map(({ property }) => property),
    ).toEqual(expect.arrayContaining(['action', 'shadow', 'animation']));
  });

  it('validates contrast against the effective card surface', () => {
    expect(() => checkFestivalTheme({ ...theme, card: { surface: theme.foreground } })).toThrow(
      'readable text',
    );
    expect(() => checkFestivalTheme({ ...theme, card: { action: theme.surface } })).toThrow(
      'readable text',
    );
    expect(() => checkFestivalTheme({ ...theme, card: { quota: theme.surface } })).toThrow(
      'quota color',
    );
  });

  it('distinguishes every theme text and indicator failure from optional border warnings', () => {
    const dark = theme.surface;
    const invalid = {
      ...theme,
      card: { discount: dark, tag: dark, price: dark, action: dark, quota: dark },
    };
    expect(festivalThemeContrastIssues(invalid)).toEqual(
      expect.arrayContaining(
        ['DISCOUNT_BADGE', 'FESTIVAL_BADGE', 'PRICE', 'CARD_ACTION', 'QUOTA'].map((area) => ({
          area,
          severity: 'BLOCKER',
        })),
      ),
    );
    const cosmetic = { ...theme, card: { border: dark } };
    expect(festivalThemeContrastIssues(cosmetic)).toContainEqual({
      area: 'CARD_BORDER',
      severity: 'WARNING',
    });
    expect(() => checkFestivalTheme(cosmetic)).not.toThrow();
    const emphasized = { ...theme, card: { action: theme.accent, border: theme.accent } };
    expect(festivalThemeContrastIssues(emphasized)).toContainEqual({
      area: 'HOVER_BORDER',
      severity: 'WARNING',
    });
    expect(
      festivalThemeContrastIssues({
        ...emphasized,
        card: { ...emphasized.card, hoverEmphasis: false },
      }),
    ).not.toContainEqual({ area: 'HOVER_BORDER', severity: 'WARNING' });
  });

  it('rejects a gradient whose endpoints pass and whose center loses contrast', () => {
    const gradient = {
      ...theme,
      foreground: '#000000',
      surface: '#ffffff',
      background: '#ff0000',
      gradient: '#009900',
    };
    expect(hasGradientContrast(gradient.foreground, gradient.background, gradient.gradient)).toBe(
      true,
    );
    expect(festivalThemeContrastIssues(gradient)).toContainEqual({
      area: 'PAGE_TEXT',
      severity: 'BLOCKER',
    });
    expect(() => checkFestivalTheme(gradient)).toThrow('contrasts with all festival backgrounds');
  });
});
