// API smoke test against the in-memory database (no MongoDB needed). Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, describeDbError } from './app.js';
import { setDbForTests } from './db.js';
import { createMemoryDb } from './devdb.js';

let server;
let base;

before(async () => {
  setDbForTests(createMemoryDb());
  delete process.env.RESEND_API_KEY;
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server?.close());

const call = async (method, path, body) => {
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
  assert.equal(created.status, 201);
  const { key, members } = created.body.trip;
  assert.ok(key.length >= 20);
  const [h, r, s] = members.map((m) => m.id);

  const bad = await call('POST', `/trips/${key}/entries`, { desc: 'Hotel', amount: 900000, paidBy: h, split: { type: 'percent', vals: { [h]: 50 } } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /100%/);

  const exp = await call('POST', `/trips/${key}/entries`, {
    desc: 'Hotel', amount: 900000, paidBy: h, date: '2026-12-20', split: { type: 'equal', include: { [h]: true, [r]: true, [s]: true } },
  });
  assert.equal(exp.status, 201);
  assert.deepEqual(exp.body.entry.shares, { [h]: 300000, [r]: 300000, [s]: 300000 });

  const pay = await call('POST', `/trips/${key}/entries`, { kind: 'payment', from: r, to: h, amount: 300000, date: '2026-12-21' });
  assert.equal(pay.status, 201);

  const got = await call('GET', `/trips/${key}`);
  assert.equal(got.body.entries.length, 2);
  assert.equal(got.body.trip.emailEnabled, false);

  const del = await call('DELETE', `/trips/${key}/members/${r}`);
  assert.equal(del.status, 400);

  const added = await call('POST', `/trips/${key}/members`, { name: 'Zoya', email: 'zoya@example.com' });
  assert.equal(added.body.trip.members.length, 4);

  const mail = await call('POST', `/trips/${key}/email`, { type: 'invite', memberId: h });
  assert.equal(mail.status, 503);

  assert.equal((await call('GET', '/trips/doesnotexist-doesnotexist')).status, 404);
  assert.equal((await call('DELETE', `/trips/${key}`)).status, 204);
  assert.equal((await call('GET', `/trips/${key}`)).status, 404);
});

test('describeDbError explains common Atlas failures', () => {
  const err = (name, message) => Object.assign(new Error(message), { name });
  const tlsReject = err(
    'MongoServerSelectionError',
    'C0B7:error:0A000438:SSL routines:ssl3_read_bytes:tlsv1 alert internal error:ssl/record/rec_layer_s3.c:907:SSL alert number 80',
  );
  assert.match(describeDbError(tlsReject), /Network Access/);
  assert.match(describeDbError(tlsReject), /rejected this server's IP/);
  assert.match(describeDbError(err('MongoServerError', 'bad auth : Authentication failed.')), /username or password/);
  assert.match(describeDbError(err('MongoAPIError', 'querySrv ENOTFOUND _mongodb._tcp.cluster0.x.mongodb.net')), /can't be found/);
  assert.match(describeDbError(err('MongoParseError', 'Password contains unescaped characters')), /URL-encoded/);
  assert.match(describeDbError(err('MongoServerSelectionError', 'Server selection timed out after 8000 ms')), /paused/);
  assert.equal(describeDbError(new Error('something else')), null);
});
