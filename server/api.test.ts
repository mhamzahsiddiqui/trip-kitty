// API smoke test against the in-memory database (no MongoDB needed). Run: npm test
import { test, expect, beforeAll, afterAll } from 'vitest';
import { createApp, describeDbError } from './app';
import { setDbForTests } from './db';
import { createMemoryDb } from './devdb';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Member, Trip } from '../shared/types';

let server: Server | undefined;
let base: string;

beforeAll(() => {
  setDbForTests(createMemoryDb());
  delete process.env.RESEND_API_KEY;
  server = createApp().listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => server?.close());

const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};

test('full trip flow', async () => {
  const created = await call('POST', '/trips', {
    name: 'Goa',
    currency: 'INR',
    members: [{ name: 'Hamzah', email: 'h@example.com' }, { name: 'Ravi', phone: '98765 43210' }, { name: 'Sara' }],
  });
  expect(created.status).toBe(201);
  const { key, members } = created.body.trip;
  expect(key.length).toBeGreaterThanOrEqual(20);
  const [h, r, s] = (members as Member[]).map((m) => m.id) as [string, string, string];

  const bad = await call('POST', `/trips/${key}/entries`, { desc: 'Hotel', amount: 900000, paidBy: h, split: { type: 'percent', vals: { [h]: 50 } } });
  expect(bad.status).toBe(400);
  expect(bad.body.error).toMatch(/100%/);

  const exp = await call('POST', `/trips/${key}/entries`, {
    desc: 'Hotel',
    amount: 900000,
    paidBy: h,
    date: '2026-12-20',
    split: { type: 'equal', include: { [h]: true, [r]: true, [s]: true } },
  });
  expect(exp.status).toBe(201);
  expect(exp.body.entry.shares).toEqual({ [h]: 300000, [r]: 300000, [s]: 300000 });

  const pay = await call('POST', `/trips/${key}/entries`, { kind: 'payment', from: r, to: h, amount: 300000, date: '2026-12-21' });
  expect(pay.status).toBe(201);

  const got = await call('GET', `/trips/${key}`);
  expect(got.body.entries).toHaveLength(2);
  expect(got.body.trip.emailEnabled).toBe(false);

  const del = await call('DELETE', `/trips/${key}/members/${r}`);
  expect(del.status).toBe(400);

  const added = await call('POST', `/trips/${key}/members`, { name: 'Zoya', email: 'zoya@example.com' });
  expect(added.body.trip.members).toHaveLength(4);

  const mail = await call('POST', `/trips/${key}/email`, { type: 'invite', memberId: h });
  expect(mail.status).toBe(503);

  expect((await call('GET', '/trips/doesnotexist-doesnotexist')).status).toBe(404);
  expect((await call('DELETE', `/trips/${key}`)).status).toBe(204);
  expect((await call('GET', `/trips/${key}`)).status).toBe(404);
});

test('balances: your side of every trip in one request', async () => {
  const newTrip = async (name: string, people: object[]) => {
    const { trip } = (await call('POST', '/trips', { name, currency: 'INR', members: people })).body;
    return { key: trip.key as string, ids: (trip.members as Member[]).map((m) => m.id) as [string, string, string] };
  };
  const goa = await newTrip('Goa', [{ name: 'Hamzah' }, { name: 'Ravi', phone: '98765 43210' }, { name: 'Sara' }]);
  const manali = await newTrip('Manali', [{ name: 'Hamzah' }, { name: 'Sara' }]);
  const spend = (key: string, amount: number, paidBy: string, among: string[]) =>
    call('POST', `/trips/${key}/entries`, {
      desc: 'Food',
      amount,
      paidBy,
      split: { type: 'equal', include: Object.fromEntries(among.map((id) => [id, true])) },
    });
  await spend(goa.key, 90000, goa.ids[0], goa.ids);
  await spend(manali.key, 50000, manali.ids[1], manali.ids.slice(0, 2));

  const ask = (trips: unknown) => call('POST', '/balances', { trips });
  const res = await ask([
    { key: goa.key, me: goa.ids[0] },
    { key: manali.key, me: manali.ids[0] },
    { key: 'deleted-trip-deleted-trip', me: 'x' },
  ]);
  expect(res.status).toBe(200);
  expect(res.body.trips).toEqual([
    {
      key: goa.key,
      name: 'Goa',
      currency: 'INR',
      people: [
        { person: { name: 'Ravi', phone: '98765 43210', email: '' }, amount: 30000 },
        { person: { name: 'Sara', phone: '', email: '' }, amount: 30000 },
      ],
    },
    { key: manali.key, name: 'Manali', currency: 'INR', people: [{ person: { name: 'Sara', phone: '', email: '' }, amount: -25000 }] },
  ]);

  // Payments between other people are not yours to see here, and an unknown "me" is reported rather than shown as settled.
  expect((await ask([{ key: goa.key, me: goa.ids[1] }])).body.trips[0].people).toEqual([{ person: { name: 'Hamzah', phone: '', email: '' }, amount: -30000 }]);
  expect((await ask([{ key: goa.key, me: 'someone-else' }])).body.trips[0].people).toBeNull();

  expect((await ask('nope')).status).toBe(400);
  expect((await ask(Array.from({ length: 31 }, () => ({ key: goa.key, me: 'x' })))).status).toBe(400);
  // Values that aren't strings must never reach the query as operators.
  expect((await ask([{ key: { $ne: '' }, me: 'x' }])).body.trips).toEqual([]);
});

test('saving an entry twice with the same id keeps one entry', async () => {
  const newTrip = async () =>
    (await call('POST', '/trips', { name: 'Goa', currency: 'INR', members: [{ name: 'Hamzah' }, { name: 'Sara' }] })).body.trip as Trip;
  const trip = await newTrip();
  const [h, s] = trip.members.map((m) => m.id) as [string, string];
  const dinner = { id: 'client-made-id-1', desc: 'Dinner', amount: 50000, paidBy: h, split: { type: 'equal', include: { [h]: true, [s]: true } } };

  const first = await call('POST', `/trips/${trip.key}/entries`, dinner);
  expect(first.status).toBe(201);
  expect(first.body.entry.id).toBe('client-made-id-1');

  // Retried after a lost response, with the amount corrected in the meantime.
  const again = await call('POST', `/trips/${trip.key}/entries`, { ...dinner, amount: 60000 });
  expect(again.status).toBe(200);
  expect(again.body.entry.createdAt).toBe(first.body.entry.createdAt);
  const { entries } = (await call('GET', `/trips/${trip.key}`)).body;
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ amount: 60000, shares: { [h]: 30000, [s]: 30000 } });

  // Another trip can't take over or overwrite that entry.
  const other = await newTrip();
  const [o] = other.members.map((m) => m.id) as [string];
  const stolen = await call('POST', `/trips/${other.key}/entries`, { ...dinner, paidBy: o, split: { type: 'equal', include: { [o]: true } } });
  expect(stolen.status).toBe(409);
  expect((await call('GET', `/trips/${trip.key}`)).body.entries[0].desc).toBe('Dinner');

  for (const id of ['short', { $ne: '' }, 'has spaces in it', '']) {
    expect((await call('POST', `/trips/${trip.key}/entries`, { ...dinner, id })).status).toBe(400);
  }
});

test('describeDbError explains common Atlas failures', () => {
  const err = (name: string, message: string) => Object.assign(new Error(message), { name });
  const tlsReject = err(
    'MongoServerSelectionError',
    'C0B7:error:0A000438:SSL routines:ssl3_read_bytes:tlsv1 alert internal error:ssl/record/rec_layer_s3.c:907:SSL alert number 80',
  );
  expect(describeDbError(tlsReject)).toMatch(/Network Access/);
  expect(describeDbError(tlsReject)).toMatch(/rejected this server's IP/);
  expect(describeDbError(err('MongoServerError', 'bad auth : Authentication failed.'))).toMatch(/username or password/);
  expect(describeDbError(err('MongoAPIError', 'querySrv ENOTFOUND _mongodb._tcp.cluster0.x.mongodb.net'))).toMatch(/can't be found/);
  expect(describeDbError(err('MongoParseError', 'Password contains unescaped characters'))).toMatch(/URL-encoded/);
  expect(describeDbError(err('MongoServerSelectionError', 'Server selection timed out after 8000 ms'))).toMatch(/paused/);
  expect(describeDbError(new Error('something else'))).toBeNull();
});
