import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import Home from './Home';
import { api } from '../api';
import { cacheBalances, rememberTrip, setMe } from '../lib/local';
import type { TripBalance } from '../../shared/types';

const getBalances = vi.spyOn(api, 'getBalances');
beforeEach(() => {
  getBalances.mockReset(); // in braces: Vitest would run a returned mock as a cleanup function
});

const simran = { id: 's', name: 'Simran', phone: '', email: '' };
const hamzah = { id: 'h', name: 'Hamzah', phone: '', email: '' };
const openTrip = (name: string, me: string | null = 'h') => {
  rememberTrip({ key: name.toLowerCase(), name, currency: 'INR', members: [hamzah, simran] });
  if (me) setMe(name.toLowerCase(), me);
};
const balance = (name: string, amount: number): TripBalance => ({
  key: name.toLowerCase(),
  name,
  currency: 'INR',
  people: amount ? [{ person: simran, amount }] : [],
});
const renderHome = () =>
  render(
    <MemoryRouter>
      <Home />
    </MemoryRouter>,
  );
const section = () => screen.getByRole('region', { name: 'Your balances' });

test('groups what you owe and get back by person, linking to each trip', async () => {
  openTrip('Delhi');
  openTrip('Hyderabad');
  getBalances.mockResolvedValue({ trips: [balance('Delhi', -120000), balance('Hyderabad', 320000)] });
  renderHome();

  expect(await within(section()).findByText('Simran')).toBeInTheDocument();
  expect(section()).toHaveTextContent('You get back₹3,200You owe₹1,200');
  expect(section()).toHaveTextContent('Simranowes you ₹2,000 overall');
  expect(within(section()).getByRole('link', { name: /Hyderabad · owes you ₹3,200/ })).toHaveAttribute('href', '/t/hyderabad');
  expect(within(section()).getByRole('link', { name: /Delhi · you owe ₹1,200/ })).toHaveAttribute('href', '/t/delhi');
});

test('says so when everything is settled', async () => {
  openTrip('Delhi');
  getBalances.mockResolvedValue({ trips: [balance('Delhi', 0)] });
  renderHome();
  expect(await screen.findByText('You’re all settled up')).toBeInTheDocument();
});

test('asks who you are on trips where it is not known, and only requests the others', async () => {
  openTrip('Goa', null);
  openTrip('Delhi');
  getBalances.mockResolvedValue({ trips: [balance('Delhi', 0)] });
  renderHome();
  await screen.findByText('You’re all settled up');
  expect(getBalances).toHaveBeenCalledWith([{ key: 'delhi', me: 'h' }]);
  expect(section()).toHaveTextContent('Not counted yet: Goa. Open it and pick which person is you.');
});

test('keeps the last known amounts when refreshing fails, and can try again', async () => {
  openTrip('Delhi');
  cacheBalances([balance('Delhi', -120000)]);
  getBalances.mockRejectedValueOnce(new Error('offline'));
  renderHome();
  expect(section()).toHaveTextContent('You owe₹1,200');
  expect(await screen.findByText(/may be out of date/)).toBeInTheDocument();

  getBalances.mockResolvedValue({ trips: [balance('Delhi', -50000)] });
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(section()).toHaveTextContent('You owe₹500'));
  expect(screen.queryByText(/may be out of date/)).not.toBeInTheDocument();
});

test('never shows "settled" or partial totals for a trip that has not been loaded', async () => {
  openTrip('Delhi');
  cacheBalances([balance('Delhi', -120000)]);
  openTrip('Goa'); // opened since the last visit, so nothing is cached for it
  getBalances.mockRejectedValue(new Error('offline'));
  renderHome();
  expect(await screen.findByText(/Couldn’t load your balances/)).toBeInTheDocument();
  expect(section()).not.toHaveTextContent('settled');
  expect(section()).not.toHaveTextContent('₹');
});
