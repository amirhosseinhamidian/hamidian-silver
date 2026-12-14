import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GiftFinderWizard } from './gift-finder-wizard';

describe('GiftFinderWizard', () => {
  it('lets shoppers change and clear preselected answers', () => {
    render(
      <GiftFinderWizard
        initialChoices={{ recipient: 'recipient:mother' }}
        options={{
          recipient: [
            { value: 'recipient:mother', label: 'مادر' },
            { value: 'recipient:father', label: 'پدر' },
          ],
          occasion: [],
          category: [],
          style: [],
        }}
      />,
    );

    const recipients = within(screen.getByRole('group', { name: 'گیرندهٔ هدیه' }));
    const mother = recipients.getByRole('button', { name: 'مادر' });
    const father = recipients.getByRole('button', { name: 'پدر' });
    expect(mother).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(father);
    expect(mother).toHaveAttribute('aria-pressed', 'false');
    expect(father).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(recipients.getByRole('button', { name: 'تفاوتی ندارد' }));
    expect(father).toHaveAttribute('aria-pressed', 'false');
  });
});
