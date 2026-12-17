// Saving in the background, against a fake server whose replies the tests hold back, reorder or fail.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import Trip from './Trip';
import { api, ApiError } from '../api';
import { tripQueryKey } from '../lib/query';
import { renderApp } from '../test/render';
import type { Entry, EntryInput, Trip as TripType } from '../../shared/types';

const KEY = 'test-trip-key-123456';
const offline = () => new ApiError('Could not reach the server. Check your connection.');

let trip: TripType;
let stored: Entry[];
/** Waiting requests, oldest first. Each is released by `reply()` or `fail()`. */
let waiting: { name: string; run: () => unknown; resolve: (v: unknown) => void; reject: (e: Error) => void }[];

const store = (id: string, input: EntryInput): Entry => {
  const times = { id, createdAt: stored.find((e) => e.id === id)?.createdAt ?? Date.now(), updatedAt: Date.now() };
  const entry: Entry = input.kind === 'payment' ? { ...input, ...times } : { ...input, ...times, shares: { h: input.amount / 2, s: input.amount / 2 } };
  stored = [...stored.filter((e) => e.id !== id), entry];
  return entry;
};
const hold =
  <A extends unknown[]>(name: string, run: (...args: A) => unknown) =>
  (...args: A) =>
    new Promise<never>((resolve, reject) => waiting.push({ name, run: () => run(...args), resolve: resolve as (v: unknown) => void, reject }));
const next = async () => {
  await waitFor(() => expect(waiting).not.toHaveLength(0));
  const request = waiting.shift();
  if (!request) throw new Error('No request waiting');
  return request;
};
const reply = async () => {
  const r = await next();
  await act(async () => r.resolve(await r.run()));
  return r.name;
};
const fail = async (error: Error = offline()) => {
  const r = await next();
  await act(async () => r.reject(error)); // eslint-disable-line @typescript-eslint/require-await -- flushes the updates
};

const getTrip = vi.spyOn(api, 'getTrip');
const addEntry = vi.spyOn(api, 'addEntry');

const expense = (id: string, desc: string, amount: number): Entry => ({
  id,
  kind: 'expense',
  desc,
  amount,
  paidBy: 'h',
  date: '2026-12-20',
  split: { type: 'equal', include: { h: true, s: true }, vals: {} },
  shares: { h: amount / 2, s: amount / 2 },
  createdAt: 1,
  updatedAt: 1,
});

beforeEach(() => {
  waiting = [];
  stored = [expense('ferry', 'Ferry', 80000)];
  trip = {
    key: KEY,
    name: 'Goa',
    currency: 'INR',
    emailEnabled: false,
    createdAt: 0,
    updatedAt: 0,
    members: [
      { id: 'h', name: 'Hamzah', phone: '', email: '' },
      { id: 's', name: 'Simran', phone: '', email: '' },
    ],
  };
  getTrip.mockReset().mockImplementation(() => Promise.resolve({ trip, entries: [...stored] }));
  addEntry.mockReset().mockImplementation(hold('add', (_key, { id, ...input }) => ({ entry: store(id, input) })));
  vi.spyOn(api, 'updateEntry').mockImplementation(hold('edit', (_key, id, input) => ({ entry: store(id, input) })));
  vi.spyOn(api, 'deleteEntry').mockImplementation(
    hold('delete', (_key, id) => {
      stored = stored.filter((e) => e.id !== id);
    }),
  );
  vi.spyOn(api, 'updateTrip').mockImplementation(hold('rename', (_key, patch) => ({ trip: (trip = { ...trip, ...patch }) })));
});

async function openTrip() {
  const queryClient = renderApp(
    <Routes>
      <Route path="/t/:tripKey" element={<Trip />} />
    </Routes>,
    `/t/${KEY}`,
  );
  await screen.findByText('Ferry');
  const startRefresh = () => queryClient.refetchQueries({ queryKey: tripQueryKey(KEY) });
  return { user: userEvent.setup(), startRefresh, refresh: () => act(startRefresh) };
}
type User = ReturnType<typeof userEvent.setup>;

const row = (text: string) => screen.findByRole('button', { name: new RegExp(text) });
const total = () => screen.getByText('Total spent').parentElement;
const problems = () => screen.findByRole('list', { name: "Changes that weren't saved" });

async function add(user: User, desc: string, amount: string) {
  await user.click(screen.getByRole('button', { name: '+ Add expense' }));
  await user.type(screen.getByLabelText('What was it for?'), desc);
  await user.type(screen.getByLabelText(/Amount/), amount);
  await user.click(screen.getByRole('button', { name: 'Save' }));
}
async function changeAmount(user: User, desc: string, amount: string) {
  await user.click(await row(desc));
  await user.clear(screen.getByLabelText(/Amount/));
  await user.type(screen.getByLabelText(/Amount/), amount);
  await user.click(screen.getByRole('button', { name: 'Save' }));
}

test('an added expense shows at once, with the totals, before the server replies', async () => {
  const { user } = await openTrip();
  await add(user, 'Dinner', '500');

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(await row('Dinner')).toHaveTextContent('Saving…');
  expect(total()).toHaveTextContent('₹1,300');
  expect(stored).toHaveLength(1);

  await reply();
  expect(await screen.findByText('Expense added')).toBeInTheDocument();
  expect(await row('Dinner')).not.toHaveTextContent('Saving…');
  expect(screen.getAllByText('Dinner')).toHaveLength(1);
  expect(total()).toHaveTextContent('₹1,300');
});

describe('when a save fails', () => {
  test('it is undone, and trying again reopens the form with everything that was typed', async () => {
    const { user } = await openTrip();
    await add(user, 'Dinner', '500');
    await fail();

    expect(await problems()).toHaveTextContent('Couldn’t save “Dinner”. Could not reach the server.');
    expect(screen.queryByRole('button', { name: /Dinner/ })).not.toBeInTheDocument();
    expect(total()).toHaveTextContent('₹800');

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('dialog', { name: 'Add expense' })).toBeInTheDocument();
    expect(screen.getByLabelText('What was it for?')).toHaveValue('Dinner');
    expect(screen.getByLabelText(/Amount/)).toHaveValue('500');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('list', { name: "Changes that weren't saved" })).not.toBeInTheDocument());
    await reply();
    expect(await row('Dinner')).toBeInTheDocument();
  });

  test('trying again after a lost reply does not add it twice', async () => {
    const { user } = await openTrip();
    await add(user, 'Dinner', '500');
    const request = await next();
    await request.run(); // the server saved it…
    getTrip.mockRejectedValue(offline()); // and with no connection, a refresh can't reveal that
    await act(async () => request.reject(offline())); // eslint-disable-line @typescript-eslint/require-await -- …but the reply never arrived

    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    getTrip.mockImplementation(() => Promise.resolve({ trip, entries: [...stored] }));
    await reply();

    await waitFor(() => expect(total()).toHaveTextContent('₹1,300'));
    expect(stored.filter((e) => e.kind === 'expense' && e.desc === 'Dinner')).toHaveLength(1);
  });

  test('a deleted expense comes back, and can be deleted again', async () => {
    const { user } = await openTrip();
    const deleteFerry = async () => {
      await user.click(await row('Ferry'));
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await user.click(screen.getByRole('button', { name: 'Tap again to confirm' }));
    };
    await deleteFerry();
    await waitFor(() => expect(screen.queryByText('Ferry')).not.toBeInTheDocument());
    await fail();
    expect(await row('Ferry')).toBeInTheDocument();

    await user.click(within(await problems()).getByRole('button', { name: 'Try again' }));
    await reply();
    await waitFor(() => expect(screen.queryByText(/Ferry/)).not.toBeInTheDocument());
    expect(stored).toHaveLength(0);
  });

  test('it can be discarded', async () => {
    const { user } = await openTrip();
    await add(user, 'Dinner', '500');
    await fail();
    await user.click(within(await problems()).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: "Changes that weren't saved" })).not.toBeInTheDocument());
  });

  test('only that change is undone, not others made around the same time', async () => {
    const { user } = await openTrip();
    await add(user, 'Dinner', '500');
    await add(user, 'Taxi', '200');
    expect(total()).toHaveTextContent('₹1,500');
    await fail(); // Dinner
    expect(await row('Taxi')).toBeInTheDocument();
    expect(total()).toHaveTextContent('₹1,000');
    await reply(); // Taxi
    await waitFor(() => expect(stored).toHaveLength(2));
    expect(total()).toHaveTextContent('₹1,000');
  });
});

describe('refreshes and quick edits', () => {
  test('a refresh in the middle of a save does not wipe it out or double it', async () => {
    const { user, refresh } = await openTrip();
    await add(user, 'Dinner', '500');
    await refresh(); // the server doesn't have it yet
    expect(await row('Dinner')).toBeInTheDocument();

    const request = await next();
    const result = await request.run();
    await refresh(); // now it does, but the save's own reply is still on its way
    expect(screen.getAllByText('Dinner')).toHaveLength(1);
    expect(total()).toHaveTextContent('₹1,300');
    await act(async () => request.resolve(result)); // eslint-disable-line @typescript-eslint/require-await -- flushes the updates
    expect(total()).toHaveTextContent('₹1,300');
  });

  test('a slow refresh that started before the save cannot bring back old data', async () => {
    const { user, startRefresh } = await openTrip();
    const old = { trip, entries: [...stored] };
    let finishOld: ((v: typeof old) => void) | undefined;
    getTrip.mockImplementationOnce(() => new Promise((resolve) => (finishOld = resolve)));
    void startRefresh();
    await add(user, 'Dinner', '500');
    await add(user, 'Taxi', '200'); // still queued, so nothing refreshes the trip yet
    await reply();
    await act(async () => finishOld?.(old)); // eslint-disable-line @typescript-eslint/require-await -- flushes the updates
    await screen.findByText('Expense added');
    expect(await row('Dinner')).toBeInTheDocument();
    expect(total()).toHaveTextContent('₹1,500');
  });

  test('two quick edits are sent in order and the last one wins', async () => {
    const { user } = await openTrip();
    await changeAmount(user, 'Ferry', '900');
    await changeAmount(user, 'Ferry', '1000');
    expect(total()).toHaveTextContent('₹1,000');
    expect(waiting).toHaveLength(1); // the second waits for the first

    await reply();
    expect(total()).toHaveTextContent('₹1,000');
    await reply();
    await waitFor(() => expect(stored[0]?.amount).toBe(100000));
    expect(total()).toHaveTextContent('₹1,000');
  });

  test('an expense edited before it was saved survives the first save failing', async () => {
    const { user } = await openTrip();
    await add(user, 'Dinner', '500');
    await changeAmount(user, 'Dinner', '600');
    await fail();
    expect(total()).toHaveTextContent('₹1,400');
    expect(screen.queryByRole('list', { name: "Changes that weren't saved" })).not.toBeInTheDocument();
    expect(await reply()).toBe('add'); // created, since the server never got the first one
    await waitFor(() => expect(stored).toHaveLength(2));
    expect(addEntry.mock.calls[0]?.[1].id).toBe(addEntry.mock.calls[1]?.[1].id);
  });
});

test('renaming the trip shows at once and is undone if it fails', async () => {
  const { user } = await openTrip();
  await user.click(screen.getByRole('tab', { name: 'People' }));
  await user.click(screen.getByRole('button', { name: /Edit trip|Trip details|Rename/i }));
  await user.clear(screen.getByLabelText('Trip name'));
  await user.type(screen.getByLabelText('Trip name'), 'Gokarna');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('heading', { name: 'Gokarna' })).toBeInTheDocument();
  await fail();
  expect(await screen.findByRole('heading', { name: 'Goa' })).toBeInTheDocument();
  expect(await problems()).toHaveTextContent('Couldn’t save the trip details');
});

test('says so when the trip was deleted by someone else', async () => {
  const { refresh } = await openTrip();
  getTrip.mockRejectedValue(new ApiError('Trip not found. Check the link.', 404));
  await refresh();
  expect(await screen.findByText('Trip not found. Check the link.')).toBeInTheDocument();
});
