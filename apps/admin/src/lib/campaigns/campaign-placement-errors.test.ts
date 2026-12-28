import { expect, it } from 'vitest';
import { readPlacementErrors, validatePlacementFields } from './campaign-placement-errors';

it('points to every incomplete active placement and ignores inactive controls', () => {
  const form = document.createElement('form');
  form.innerHTML = `
    <div data-placement-slot="HOME_HERO"><input id="priority-HOME_HERO" name="priority-HOME_HERO" value="۱۰۱"></div>
    <div data-placement-slot="COUNTDOWN"><input id="countdown-mobile-height" name="countdown-mobile-height" value="9" type="number" min="48" max="320"></div>
    <input id="priority-CATALOG" name="priority-CATALOG" value="-5">
  `;
  const errors = validatePlacementFields(
    form,
    ['HOME_HERO', 'COUNTDOWN'],
    { startsTehran: '1405-10-01 10:00', endsTehran: '1405-10-02 10:00' },
    false,
  );
  expect(Object.keys(errors).sort()).toEqual(
    ['HOME_HERO-media', 'countdown-mobile-height', 'priority-HOME_HERO'].sort(),
  );
});

it('maps nested API validation paths through the submitted placement order', async () => {
  const response = Response.json(
    {
      error: {
        message:
          'placements.1.appearance.display.homePosition must not be greater than 100, placements.0.priority must be an integer number',
      },
    },
    { status: 400 },
  );
  const result = await readPlacementErrors(response, [
    { slot: 'CATALOG', priority: 0 },
    { slot: 'HOME_HERO', priority: 1 },
  ]);
  expect(Object.keys(result.errors).sort()).toEqual(['HOME_HERO-homePosition', 'priority-CATALOG']);
});

it('assigns a server-side media rule to its slot and keeps general failures separate', async () => {
  const specific = await readPlacementErrors(
    Response.json(
      {
        error: {
          message: 'Choose a desktop image for the main homepage slide.',
          details: { placementSlot: 'HOME_HERO' },
        },
      },
      { status: 400 },
    ),
    [{ slot: 'HOME_HERO', priority: 0 }],
  );
  expect(specific.errors['HOME_HERO-media']).toMatch(/تصویر/);
  const general = await readPlacementErrors(Response.json({}, { status: 503 }), [
    { slot: 'HOME_HERO', priority: 0 },
  ]);
  expect(general.errors).toEqual({});
  expect(general.message).toMatch(/دوباره/);
});
