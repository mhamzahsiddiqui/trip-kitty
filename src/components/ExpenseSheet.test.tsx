import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import ExpenseSheet from './ExpenseSheet';
import type { Expense, ExpenseInput, Trip } from '../../shared/types';

const trip: Trip = {
  key: 'test-trip-key-123456',
  name: 'Goa',
  currency: 'INR',
  emailEnabled: false,
  createdAt: 0,
  updatedAt: 0,
  members: [
    { id: 'a', name: 'Aman', phone: '', email: '' },
    { id: 'b', name: 'Bilal', phone: '', email: '' },
    { id: 'c', name: 'Chitra', phone: '', email: '' },
  ],
};

function setup(props: Partial<Parameters<typeof ExpenseSheet>[0]> = {}) {
  const onSave = vi.fn<(e: ExpenseInput) => void>();
  const onDelete = vi.fn();
  const onClose = vi.fn();
  render(<ExpenseSheet trip={trip} defaultPayer="b" onSave={onSave} onDelete={onDelete} onClose={onClose} {...props} />);
  return { user: userEvent.setup(), onSave, onDelete, onClose };
}

const save = () => screen.getByRole('button', { name: 'Save' });
const status = () => screen.getByText((_, el) => el?.classList.contains('status') ?? false);
const rowFor = (name: string) => {
  const row = screen.getByText(name, { selector: '.srow .sname' }).closest<HTMLElement>('.srow');
  if (!row) throw new Error(`No split row for ${name}`);
  return row;
};

describe('ExpenseSheet', () => {
  test('guides the user until the form is valid', async () => {
    const { user } = setup();
    expect(status()).toHaveTextContent('Enter the amount');
    expect(save()).toBeDisabled();

    await user.type(screen.getByLabelText(/Amount/), '100');
    expect(status()).toHaveTextContent('Add a description');
    expect(save()).toBeDisabled();

    await user.type(screen.getByLabelText('What was it for?'), 'Cab');
    expect(status()).toHaveTextContent('₹100 split between 3 people');
    expect(save()).toBeEnabled();
  });

  test('previews an equal split, handing leftover paise to the first people', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText('What was it for?'), 'Cab');
    await user.type(screen.getByLabelText(/Amount/), '100');

    expect(within(rowFor('Aman')).getByText('₹33.34')).toBeInTheDocument();
    expect(within(rowFor('Bilal')).getByText('₹33.33')).toBeInTheDocument();
    expect(within(rowFor('Chitra')).getByText('₹33.33')).toBeInTheDocument();

    await user.click(within(rowFor('Chitra')).getByRole('checkbox'));
    expect(within(rowFor('Aman')).getByText('₹50')).toBeInTheDocument();
    expect(status()).toHaveTextContent('₹100 split between 2 people');
  });

  test('blocks an exact split that does not add up to the total', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText('What was it for?'), 'Hotel');
    await user.type(screen.getByLabelText(/Amount/), '1000');
    await user.click(screen.getByRole('button', { name: 'Exact' }));

    await user.type(screen.getByLabelText('Aman'), '600');
    await user.type(screen.getByLabelText('Bilal'), '300');
    expect(status()).toHaveTextContent('₹100 still to assign');
    expect(save()).toBeDisabled();

    await user.type(screen.getByLabelText('Chitra'), '100');
    expect(status()).toHaveTextContent('₹1,000 split between 3 people');
    expect(save()).toBeEnabled();
  });

  test('saves amounts as integer paise with the chosen payer and split', async () => {
    const { user, onSave } = setup();
    await user.type(screen.getByLabelText('What was it for?'), 'Dinner');
    await user.type(screen.getByLabelText(/Amount/), '1,250.50');
    await user.selectOptions(screen.getByLabelText('Paid by'), 'Aman');
    await user.click(save());

    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({
      kind: 'expense',
      desc: 'Dinner',
      amount: 125050,
      paidBy: 'a',
      split: { type: 'equal', include: { a: true, b: true, c: true } },
    });
  });

  test('starts from what was typed when trying a failed save again', async () => {
    const draft: ExpenseInput = {
      kind: 'expense',
      desc: 'Snacks',
      amount: 9050,
      paidBy: 'c',
      date: '2026-12-20',
      split: { type: 'equal', include: { a: true, c: true }, vals: {} },
    };
    const { user, onSave } = setup({ draft });
    expect(screen.getByRole('dialog', { name: 'Add expense' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith(draft);
  });

  test('edits an existing expense and needs two taps to delete it', async () => {
    const entry: Expense = {
      id: 'e1',
      kind: 'expense',
      desc: 'Ferry',
      amount: 90000,
      paidBy: 'c',
      date: '2026-12-20',
      split: { type: 'shares', include: {}, vals: { a: '2', b: '1' } },
      shares: { a: 60000, b: 30000 },
      createdAt: 0,
      updatedAt: 0,
    };
    const { user, onDelete } = setup({ entry });

    expect(screen.getByRole('dialog', { name: 'Edit expense' })).toBeInTheDocument();
    expect(screen.getByLabelText('What was it for?')).toHaveValue('Ferry');
    expect(screen.getByLabelText(/Amount/)).toHaveValue('900');
    expect(screen.getByLabelText('Paid by')).toHaveValue('c');
    expect(screen.getByRole('button', { name: 'Shares' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(rowFor('Aman')).getByText('₹600')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Tap again to confirm' }));
    expect(onDelete).toHaveBeenCalledOnce();
  });

  test('closes on Escape', async () => {
    const { user, onClose } = setup();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
