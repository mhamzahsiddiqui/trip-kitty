// API smoke test against the in-memory database (no MongoDB needed). Run: npm test
import { test, expect, beforeAll, afterAll } from 'vitest';
import { createApp, describeDbError } from './app';
import { setDbForTests } from './db';
import { createMemoryDb } from './devdb';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Member } from '../shared/types';

let server: Server | undefined;
let base: string;

beforeAll(async () => {
  setDbForTests(createMemoryDb());
  delete process.env.RESEND_API_KEY;
  server = createApp().listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => server?.close());

const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- responses are asserted on below
  return { status: res.status, body: text ? (JSON.parse(text) as any) : null };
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
    desc: 'Hotel', amount: 900000, paidBy: h, date: '2026-12-20', split: { type: 'equal', include: { [h]: true, [r]: true, [s]: true } },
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
