import express from 'express';
import crypto from 'node:crypto';
import { getDb } from './db.js';
import { emailEnabled, sendEmail, appUrl } from './email.js';
import { CURRENCIES, computeShares, balances, settlePlan, fmt } from '../shared/money.js';

// Anyone holding a trip's secret link (its `key`) can view and edit that trip.
// There are no accounts; the key is the access token, so it is long and random.

const INVITE_COOLDOWN_MS = 10 * 60 * 1000; // per person
const REMIND_COOLDOWN_MS = 60 * 60 * 1000; // per person
const DAILY_EMAILS_PER_TRIP = 25; // protects your free Resend quota

const newId = (bytes = 9) => crypto.randomBytes(bytes).toString('base64url');
const now = () => Date.now();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.expose = true;
  }
}
const bad = (msg) => new HttpError(400, msg);

const str = (v, max, field, { required = false } = {}) => {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (required && !s) throw bad(`${field} is required`);
  if (s.length > max) throw bad(`${field} is too long (max ${max} characters)`);
  return s;
};
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const amountOf = (v) => {
  if (!Number.isInteger(v) || v <= 0 || v > 1e11) throw bad('Amount must be a positive number');
  return v;
};

function cleanMember(m, existingId) {
  const name = str(m?.name, 40, 'Name', { required: true });
  const phone = str(m?.phone, 20, 'Mobile');
  if (phone && !/^[+\d][\d\s()-]{5,}$/.test(phone)) throw bad(`Check the mobile number for ${name}`);
  const email = str(m?.email, 120, 'Email').toLowerCase();
  if (email && !isEmail(email)) throw bad(`Check the email address for ${name}`);
  return { id: existingId || newId(6), name, phone, email };
}

function publicTrip(t) {
  return {
    key: t.key,
    name: t.name,
    currency: t.currency,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    emailEnabled: emailEnabled(),
    members: t.members.map(({ id, name, phone, email, invitedAt, remindedAt }) => ({ id, name, phone, email, invitedAt, remindedAt })),
  };
}
const publicEntry = ({ _id, tripId, ...rest }) => ({ id: _id, ...rest });

async function loadTrip(db, key) {
  if (typeof key !== 'string' || key.length < 16 || key.length > 64) throw new HttpError(404, 'Trip not found');
  const trip = await db.collection('trips').findOne({ key });
  if (!trip) throw new HttpError(404, 'Trip not found. Check the link.');
  return trip;
}
const loadEntries = (db, tripId) => db.collection('entries').find({ tripId }).sort({ date: -1, createdAt: -1 }).limit(5000).toArray();

function buildEntry(body, trip) {
  const ids = new Set(trip.members.map((m) => m.id));
  const kind = body?.kind === 'payment' ? 'payment' : 'expense';
  const date = isDate(body?.date) ? body.date : new Date().toISOString().slice(0, 10);
  const amount = amountOf(body?.amount);

  if (kind === 'payment') {
    const { from, to } = body;
    if (!ids.has(from) || !ids.has(to)) throw bad('Pick who paid and who received it');
    if (from === to) throw bad('Pick two different people');
    return { kind, from, to, amount, date, note: str(body.note, 60, 'Note') };
  }

  const desc = str(body?.desc, 80, 'Description', { required: true });
  if (!ids.has(body?.paidBy)) throw bad('Pick who paid');
  const type = body?.split?.type || 'equal';
  const include = {};
  const vals = {};
  for (const id of ids) {
    if (body?.split?.include?.[id]) include[id] = true;
    const v = body?.split?.vals?.[id];
    if (v !== undefined && v !== null && String(v).trim() !== '') vals[id] = String(v).slice(0, 20);
  }
  const split = { type, include, vals };
  // The server recomputes everyone's share so stored numbers always add up.
  const r = computeShares({ amount, split }, trip.members, trip.currency);
  if (r.error) throw bad(r.error);
  return { kind, desc, amount, paidBy: body.paidBy, date, split, shares: r.shares };
}

/** Turn MongoDB connection failures into a message that says what to fix (no secrets included). */
export function describeDbError(err) {
  const name = err?.name || '';
  const msg = String(err?.message || '');
  if (!/^Mongo/.test(name) && !/querySrv|ECONNREFUSED|ENOTFOUND|Server selection timed out/i.test(msg)) return null;
  if (name === 'MongoParseError' || name === 'MongoInvalidArgumentError') {
    return "Can't connect to the database: MONGODB_URI is not a valid connection string (special characters in the password must be URL-encoded).";
  }
  if (/auth|Authentication failed|bad auth/i.test(msg)) {
    return "Can't connect to the database: the username or password in MONGODB_URI is wrong.";
  }
  if (/querySrv|ENOTFOUND/i.test(msg)) {
    return "Can't connect to the database: the cluster address in MONGODB_URI can't be found. Check the connection string.";
  }
  // Atlas rejects IPs missing from its access list during the TLS handshake ("SSL alert number 80").
  if (/SSL alert|tlsv1 alert|SSL routines|whitelist|access list/i.test(msg)) {
    return "Can't connect to the database: Atlas rejected this server's IP. In Atlas > Network Access, add 0.0.0.0/0 and wait until it shows Active.";
  }
  if (/Server selection timed out|ECONNREFUSED|timed out/i.test(msg)) {
    return "Can't connect to the database: Atlas refused or timed out. Check the cluster is running (not paused) and Network Access allows 0.0.0.0/0.";
  }
  return "Can't connect to the database right now. Try again in a minute.";
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  const r = express.Router();

  // Health check. Also pings the database so a bad MONGODB_URI or a paused cluster shows up here.
  r.get(
    '/health',
    wrap(async (req, res) => {
      let database = 'ok';
      try {
        const db = await getDb();
        if (typeof db.command === 'function') await db.command({ ping: 1 });
      } catch (e) {
        // The raw error goes to the function log so unknown failures can still be diagnosed.
        console.error('Health check database error:', e.name, e.code ?? '', e.message);
        database = describeDbError(e) || e.message;
      }
      res.status(database === 'ok' ? 200 : 503).json({ ok: database === 'ok', database, emailEnabled: emailEnabled() });
    }),
  );

  // Create a trip
  r.post(
    '/trips',
    wrap(async (req, res) => {
      const db = await getDb();
      const name = str(req.body?.name, 60, 'Trip name', { required: true });
      const currency = CURRENCIES.includes(req.body?.currency) ? req.body.currency : 'INR';
      const members = (Array.isArray(req.body?.members) ? req.body.members : []).filter((m) => m?.name?.trim()).slice(0, 50).map((m) => cleanMember(m));
      if (members.length < 2) throw bad('Add at least two people to split with');
      const trip = { _id: newId(), key: newId(18), name, currency, members, createdAt: now(), updatedAt: now() };
      await db.collection('trips').insertOne(trip);
      res.status(201).json({ trip: publicTrip(trip), entries: [] });
    }),
  );

  // Read a trip with all its expenses and payments
  r.get(
    '/trips/:key',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, req.params.key);
      res.set('Cache-Control', 'no-store');
      res.json({ trip: publicTrip(trip), entries: (await loadEntries(db, trip._id)).map(publicEntry) });
    }),
  );

  r.patch(
    '/trips/:key',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, req.params.key);
      const set = { updatedAt: now() };
      if (req.body?.name !== undefined) set.name = str(req.body.name, 60, 'Trip name', { required: true });
      if (req.body?.currency !== undefined) {
        if (!CURRENCIES.includes(req.body.currency)) throw bad('Unsupported currency');
        set.currency = req.body.currency;
      }
      await db.collection('trips').updateOne({ _id: trip._id }, { $set: set });
      res.json({ trip: publicTrip({ ...trip, ...set }) });
    }),
  );

  r.delete(
    '/trips/:key',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, req.params.key);
      await db.collection('entries').deleteMany({ tripId: trip._id });
      await db.collection('trips').deleteOne({ _id: trip._id });
      res.status(204).end();
    }),
  );

  // People
  r.post(
    '/trips/:key/members',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, req.params.key);
      if (trip.members.length >= 50) throw bad('A trip can have up to 50 people');
      const m = cleanMember(req.body);
      await db.collection('trips').updateOne({ _id: trip._id }, { $push: { members: m }, $set: { updatedAt: now() } });
      res.status(201).json({ trip: publicTrip({ ...trip, members: [...trip.members, m] }) });
    }),
  );

  r.patch(
    '/trips/:key/members/:id',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, req.params.key);
      const old = trip.members.find((m) => m.id === req.params.id);
      if (!old) throw new HttpError(404, 'Person not found');
      const m = { ...old, ...cleanMember(req.body, old.id) };
      const members = trip.members.map((x) => (x.id === old.id ? m : x));
      await db.collection('trips').updateOne({ _id: trip._id }, { $set: { members, updatedAt: now() } });
      res.json({ trip: publicTrip({ ...trip, members }) });
    }),
  );

  r.delete(
    '/trips/:key/members/:id',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, req.params.key);
      const id = req.params.id;
      const used = await db.collection('entries').findOne({
        tripId: trip._id,
        $or: [{ paidBy: id }, { from: id }, { to: id }, { [`shares.${id}`]: { $exists: true } }],
      });
      if (used) throw bad('This person has expenses on the trip, so they can’t be removed');
      const members = trip.members.filter((m) => m.id !== id);
      if (members.length < 2) throw bad('A trip needs at least two people');
      await db.collection('trips').updateOne({ _id: trip._id }, { $set: { members, updatedAt: now() } });
      res.json({ trip: publicTrip({ ...trip, members }) });
    }),
  );

  // Expenses and payments
  r.post(
    '/trips/:key/entries',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, req.params.key);
      const entry = { _id: newId(), tripId: trip._id, ...buildEntry(req.body, trip), createdAt: now(), updatedAt: now() };
      await db.collection('entries').insertOne(entry);
      await db.collection('trips').updateOne({ _id: trip._id }, { $set: { updatedAt: now() } });
      res.status(201).json({ entry: publicEntry(entry) });
    }),
  );

  r.put(
    '/trips/:key/entries/:id',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, req.params.key);
      const existing = await db.collection('entries').findOne({ _id: req.params.id, tripId: trip._id });
      if (!existing) throw new HttpError(404, 'That expense was deleted');
      const entry = { _id: existing._id, tripId: trip._id, ...buildEntry(req.body, trip), createdAt: existing.createdAt, updatedAt: now() };
      await db.collection('entries').replaceOne({ _id: existing._id }, entry);
      await db.collection('trips').updateOne({ _id: trip._id }, { $set: { updatedAt: now() } });
      res.json({ entry: publicEntry(entry) });
    }),
  );

  r.delete(
    '/trips/:key/entries/:id',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, req.params.key);
      await db.collection('entries').deleteOne({ _id: req.params.id, tripId: trip._id });
      await db.collection('trips').updateOne({ _id: trip._id }, { $set: { updatedAt: now() } });
      res.status(204).end();
    }),
  );

  // Automatic emails: invite someone to the trip, or remind them what they owe
  r.post(
    '/trips/:key/email',
    wrap(async (req, res) => {
      if (!emailEnabled()) throw new HttpError(503, 'Automatic email is not set up yet (RESEND_API_KEY is missing)');
      const db = await getDb();
      const trip = await loadTrip(db, req.params.key);
      const type = req.body?.type === 'remind' ? 'remind' : 'invite';
      const to = trip.members.find((m) => m.id === req.body?.memberId);
      if (!to) throw new HttpError(404, 'Person not found');
      if (!to.email) throw bad(`Add an email address for ${to.name} first`);
      const from = trip.members.find((m) => m.id === req.body?.fromMemberId);
      const note = str(req.body?.note, 300, 'Note');

      const last = type === 'remind' ? to.remindedAt : to.invitedAt;
      const cooldown = type === 'remind' ? REMIND_COOLDOWN_MS : INVITE_COOLDOWN_MS;
      if (last && now() - last < cooldown) {
        const mins = Math.ceil((cooldown - (now() - last)) / 60000);
        throw new HttpError(429, `${to.name} was emailed recently. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
      }
      const day = new Date().toISOString().slice(0, 10);
      const sentToday = trip.emailLog?.day === day ? trip.emailLog.count : 0;
      if (sentToday >= DAILY_EMAILS_PER_TRIP) throw new HttpError(429, 'This trip has hit today’s email limit. Use WhatsApp instead, or try tomorrow.');

      const link = `${appUrl()}/t/${trip.key}`;
      const sender = from?.name || 'A friend';
      let mail;
      if (type === 'invite') {
        mail = {
          subject: `${sender} added you to "${trip.name}" on Trip Kitty`,
          heading: `You're on the ${trip.name} trip`,
          bodyText: `Hi ${to.name},\n\n${sender} added you to "${trip.name}" on Trip Kitty, where the group splits trip costs. Open the trip to see expenses and add your own. No sign-up needed.${note ? `\n\nMessage from ${sender}: ${note}` : ''}`,
          buttonText: 'Open the trip',
        };
      } else {
        const entries = await loadEntries(db, trip._id);
        const plan = settlePlan(balances(trip.members, entries).net).filter((p) => p.from === to.id);
        if (!plan.length) throw bad(`${to.name} doesn't owe anything right now`);
        const nameOf = (id) => trip.members.find((m) => m.id === id)?.name || 'someone';
        const total = plan.reduce((a, b) => a + b.amount, 0);
        const lines = plan.map((p) => `• ${fmt(p.amount, trip.currency)} to ${nameOf(p.to)}`).join('\n');
        mail = {
          subject: `Reminder: you owe ${fmt(total, trip.currency)} for "${trip.name}"`,
          heading: `Time to settle up for ${trip.name}`,
          bodyText: `Hi ${to.name},\n\nHere's what you owe for "${trip.name}":\n${lines}${plan.length > 1 ? `\nTotal: ${fmt(total, trip.currency)}` : ''}\n\nPay on UPI or however your group prefers, then mark it as paid in the trip.${note ? `\n\nMessage from ${sender}: ${note}` : ''}`,
          buttonText: 'See the trip balances',
        };
      }

      await sendEmail({ to: to.email, link, replyTo: from?.email || undefined, ...mail });

      const stampField = type === 'remind' ? 'remindedAt' : 'invitedAt';
      const members = trip.members.map((m) => (m.id === to.id ? { ...m, [stampField]: now() } : m));
      await db.collection('trips').updateOne({ _id: trip._id }, { $set: { members, emailLog: { day, count: sentToday + 1 } } });
      res.json({ ok: true, trip: publicTrip({ ...trip, members }) });
    }),
  );

  // Netlify rewrites /api/* to /.netlify/functions/api/*; mount on both so either path works.
  app.use('/api', r);
  app.use('/.netlify/functions/api', r);

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const dbMessage = describeDbError(err);
    if (dbMessage) {
      console.error('Database error:', err.name, err.message);
      return res.status(503).json({ error: dbMessage });
    }
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500 && !err.expose) console.error(err);
    res.status(status).json({ error: err.expose || status < 500 ? err.message : 'Something went wrong on the server. Try again.' });
  });
  return app;
}
