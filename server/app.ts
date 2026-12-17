import express, { type ErrorRequestHandler, type Request, type RequestHandler } from 'express';
import crypto from 'node:crypto';
import { getDb, type EntryDoc, type TripDoc } from './db';
import { emailEnabled, sendEmail, appUrl, type MailContent } from './email';
import { CURRENCIES, SPLIT_TYPES, computeShares, balances, settlePlan, fmt } from '../shared/money';
import { MAX_RECENT_TRIPS } from '../shared/limits';
import type { Currency, EntryInput, Member, MemberId, Split, SplitType, Trip, TripBalance, Entry } from '../shared/types';
import type { Db } from 'mongodb';

// Anyone holding a trip's secret link (its `key`) can view and edit that trip.
// There are no accounts; the key is the access token, so it is long and random.

const INVITE_COOLDOWN_MS = 10 * 60 * 1000; // per person
const REMIND_COOLDOWN_MS = 60 * 60 * 1000; // per person
const DAILY_EMAILS_PER_TRIP = 25; // protects your free Resend quota

const newId = (bytes = 9) => crypto.randomBytes(bytes).toString('base64url');
const now = () => Date.now();

class HttpError extends Error {
  readonly expose = true;
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const bad = (msg: string) => new HttpError(400, msg);

// Request bodies are untrusted JSON, so every field is `unknown` until checked.
type Body = Record<string, unknown>;
const obj = (v: unknown): Body => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Body) : {});
const bodyOf = (req: Request): Body => obj(req.body);
const idOf = (v: unknown): string => (typeof v === 'string' ? v : '');
const param = (req: Request, name: string): string => req.params[name] ?? '';

const isScalar = (v: unknown): v is string | number | boolean => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
const str = (v: unknown, max: number, field: string, { required = false } = {}) => {
  const s = isScalar(v) ? String(v).trim() : '';
  if (required && !s) throw bad(`${field} is required`);
  if (s.length > max) throw bad(`${field} is too long (max ${max} characters)`);
  return s;
};
const isEntryId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{12,40}$/.test(id);
const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const isCurrency = (c: unknown): c is Currency => (CURRENCIES as readonly unknown[]).includes(c);
const isSplitType = (t: unknown): t is SplitType => (SPLIT_TYPES as readonly unknown[]).includes(t);
const amountOf = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0 || v > 1e11) throw bad('Amount must be a positive number');
  return v;
};

function cleanMember(input: unknown, existingId?: MemberId): Member {
  const m = obj(input);
  const name = str(m.name, 40, 'Name', { required: true });
  const phone = str(m.phone, 20, 'Mobile');
  if (phone && !/^[+\d][\d\s()-]{5,}$/.test(phone)) throw bad(`Check the mobile number for ${name}`);
  const email = str(m.email, 120, 'Email').toLowerCase();
  if (email && !isEmail(email)) throw bad(`Check the email address for ${name}`);
  return { id: existingId || newId(6), name, phone, email };
}

function publicTrip(t: TripDoc): Trip {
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
const publicEntry = ({ _id, tripId: _tripId, ...rest }: EntryDoc): Entry => ({ id: _id, ...rest });

const trips = (db: Db) => db.collection<TripDoc>('trips');
const entries = (db: Db) => db.collection<EntryDoc>('entries');

async function loadTrip(db: Db, key: string): Promise<TripDoc> {
  if (key.length < 16 || key.length > 64) throw new HttpError(404, 'Trip not found');
  const trip = await trips(db).findOne({ key });
  if (!trip) throw new HttpError(404, 'Trip not found. Check the link.');
  return trip;
}
const loadEntries = (db: Db, tripId: string) => entries(db).find({ tripId }).sort({ date: -1, createdAt: -1 }).limit(5000).toArray() as Promise<EntryDoc[]>;

/** One person's side of the same settle-up plan the trip's Balances tab shows. */
function balanceFor(trip: TripDoc, tripEntries: EntryDoc[], me: MemberId): TripBalance {
  const summary = { key: trip.key, name: trip.name, currency: trip.currency };
  if (!trip.members.some((m) => m.id === me)) return { ...summary, people: null };
  const people = settlePlan(balances(trip.members, tripEntries).net).flatMap(({ from, to, amount }) => {
    if (from !== me && to !== me) return [];
    const other = trip.members.find((m) => m.id === (from === me ? to : from));
    const { name, phone, email } = other ?? { name: 'Someone', phone: '', email: '' };
    return [{ person: { name, phone, email }, amount: to === me ? amount : -amount }];
  });
  return { ...summary, people };
}

function buildEntry(body: Body, trip: TripDoc): EntryInput & { shares?: Record<MemberId, number> } {
  const ids = new Set(trip.members.map((m) => m.id));
  const kind = body.kind === 'payment' ? 'payment' : 'expense';
  const date = isDate(body.date) ? body.date : new Date().toISOString().slice(0, 10);
  const amount = amountOf(body.amount);

  if (kind === 'payment') {
    const from = idOf(body.from);
    const to = idOf(body.to);
    if (!ids.has(from) || !ids.has(to)) throw bad('Pick who paid and who received it');
    if (from === to) throw bad('Pick two different people');
    return { kind, from, to, amount, date, note: str(body.note, 60, 'Note') };
  }

  const desc = str(body.desc, 80, 'Description', { required: true });
  const paidBy = idOf(body.paidBy);
  if (!ids.has(paidBy)) throw bad('Pick who paid');
  const rawSplit = obj(body.split);
  const rawInclude = obj(rawSplit.include);
  const rawVals = obj(rawSplit.vals);
  const type = rawSplit.type ?? 'equal';
  if (!isSplitType(type)) throw bad('Unknown split type');
  const include: Split['include'] = {};
  const vals: Split['vals'] = {};
  for (const id of ids) {
    if (rawInclude[id]) include[id] = true;
    const v = rawVals[id];
    if (isScalar(v) && String(v).trim() !== '') vals[id] = String(v).slice(0, 20);
  }
  const split: Split = { type, include, vals };
  // The server recomputes everyone's share so stored numbers always add up.
  const r = computeShares({ amount, split }, trip.members, trip.currency);
  if (r.error) throw bad(r.error);
  return { kind, desc, amount, paidBy, date, split, shares: r.shares };
}

/** Turn MongoDB connection failures into a message that says what to fix (no secrets included). */
export function describeDbError(err: unknown): string | null {
  const { name, message: msg } = err instanceof Error ? err : { name: '', message: '' };
  if (!name.startsWith('Mongo') && !/querySrv|ECONNREFUSED|ENOTFOUND|Server selection timed out/i.test(msg)) return null;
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

type AsyncHandler = (req: Request, res: Parameters<RequestHandler>[1]) => Promise<unknown>;
const wrap =
  (fn: AsyncHandler): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  const r = express.Router();

  // Health check. Also pings the database so a bad MONGODB_URI or a paused cluster shows up here.
  r.get(
    '/health',
    wrap(async (_req, res) => {
      let database = 'ok';
      try {
        const db = await getDb();
        if (typeof db.command === 'function') await db.command({ ping: 1 });
      } catch (e) {
        // The raw error goes to the function log so unknown failures can still be diagnosed.
        const { name, code, message } = e as { name?: string; code?: unknown; message?: string };
        console.error('Health check database error:', name, code ?? '', message);
        database = describeDbError(e) || String(message);
      }
      res.status(database === 'ok' ? 200 : 503).json({ ok: database === 'ok', database, emailEnabled: emailEnabled() });
    }),
  );

  // Where you stand on several trips at once, for the home page.
  // A POST because trip keys are secrets: in the body they stay out of URLs and access logs.
  r.post(
    '/balances',
    wrap(async (req, res) => {
      const asked = bodyOf(req).trips;
      if (!Array.isArray(asked)) throw bad('List the trips to check');
      if (asked.length > MAX_RECENT_TRIPS) throw bad(`Ask about up to ${MAX_RECENT_TRIPS} trips at a time`);
      const meByKey = new Map((asked as unknown[]).map(obj).map((q) => [idOf(q.key), idOf(q.me)]));

      const db = await getDb();
      const found = await trips(db)
        .find({ key: { $in: [...meByKey.keys()] } })
        .toArray();
      const all = await entries(db)
        .find({ tripId: { $in: found.map((t) => t._id) } })
        .toArray();
      const byTrip = new Map<string, EntryDoc[]>(found.map((t) => [t._id, []]));
      for (const e of all) byTrip.get(e.tripId)?.push(e);

      res.set('Cache-Control', 'no-store');
      // Trips that no longer exist are left out rather than failing the whole request.
      res.json({ trips: found.map((t) => balanceFor(t, byTrip.get(t._id) ?? [], meByKey.get(t.key) ?? '')) });
    }),
  );

  // Create a trip
  r.post(
    '/trips',
    wrap(async (req, res) => {
      const db = await getDb();
      const body = bodyOf(req);
      const name = str(body.name, 60, 'Trip name', { required: true });
      const currency = isCurrency(body.currency) ? body.currency : 'INR';
      const members = (Array.isArray(body.members) ? (body.members as unknown[]) : [])
        .filter((m) => str(obj(m).name, Infinity, 'Name'))
        .slice(0, 50)
        .map((m) => cleanMember(m));
      if (members.length < 2) throw bad('Add at least two people to split with');
      const trip: TripDoc = { _id: newId(), key: newId(18), name, currency, members, createdAt: now(), updatedAt: now() };
      await trips(db).insertOne(trip);
      res.status(201).json({ trip: publicTrip(trip), entries: [] });
    }),
  );

  // Read a trip with all its expenses and payments
  r.get(
    '/trips/:key',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, param(req, 'key'));
      res.set('Cache-Control', 'no-store');
      res.json({ trip: publicTrip(trip), entries: (await loadEntries(db, trip._id)).map(publicEntry) });
    }),
  );

  r.patch(
    '/trips/:key',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, param(req, 'key'));
      const body = bodyOf(req);
      const set: Partial<TripDoc> = { updatedAt: now() };
      if (body.name !== undefined) set.name = str(body.name, 60, 'Trip name', { required: true });
      if (body.currency !== undefined) {
        if (!isCurrency(body.currency)) throw bad('Unsupported currency');
        set.currency = body.currency;
      }
      await trips(db).updateOne({ _id: trip._id }, { $set: set });
      res.json({ trip: publicTrip({ ...trip, ...set }) });
    }),
  );

  r.delete(
    '/trips/:key',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, param(req, 'key'));
      await entries(db).deleteMany({ tripId: trip._id });
      await trips(db).deleteOne({ _id: trip._id });
      res.status(204).end();
    }),
  );

  // People
  r.post(
    '/trips/:key/members',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, param(req, 'key'));
      if (trip.members.length >= 50) throw bad('A trip can have up to 50 people');
      const m = cleanMember(req.body);
      await trips(db).updateOne({ _id: trip._id }, { $push: { members: m }, $set: { updatedAt: now() } });
      res.status(201).json({ trip: publicTrip({ ...trip, members: [...trip.members, m] }) });
    }),
  );

  r.patch(
    '/trips/:key/members/:id',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, param(req, 'key'));
      const old = trip.members.find((m) => m.id === param(req, 'id'));
      if (!old) throw new HttpError(404, 'Person not found');
      const m = { ...old, ...cleanMember(req.body, old.id) };
      const members = trip.members.map((x) => (x.id === old.id ? m : x));
      await trips(db).updateOne({ _id: trip._id }, { $set: { members, updatedAt: now() } });
      res.json({ trip: publicTrip({ ...trip, members }) });
    }),
  );

  r.delete(
    '/trips/:key/members/:id',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, param(req, 'key'));
      const id = param(req, 'id');
      const used = await entries(db).findOne({
        tripId: trip._id,
        $or: [{ paidBy: id }, { from: id }, { to: id }, { [`shares.${id}`]: { $exists: true } }],
      });
      if (used) throw bad('This person has expenses on the trip, so they can’t be removed');
      const members = trip.members.filter((m) => m.id !== id);
      if (members.length < 2) throw bad('A trip needs at least two people');
      await trips(db).updateOne({ _id: trip._id }, { $set: { members, updatedAt: now() } });
      res.json({ trip: publicTrip({ ...trip, members }) });
    }),
  );

  // Expenses and payments
  // The app may choose the entry's id. Sending the same id again updates that entry instead of adding a second one,
  // so a save can safely be retried when its response was lost.
  r.post(
    '/trips/:key/entries',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, param(req, 'key'));
      const body = bodyOf(req);
      if (body.id !== undefined && !isEntryId(body.id)) throw bad('Invalid id');
      const _id = body.id ?? newId();
      const existing = body.id ? await entries(db).findOne({ _id }) : null;
      if (existing && existing.tripId !== trip._id) throw new HttpError(409, 'That id is already in use');
      const entry = { _id, tripId: trip._id, ...buildEntry(body, trip), createdAt: existing?.createdAt ?? now(), updatedAt: now() } as EntryDoc;
      // The trip is part of the filter, so this can never overwrite another trip's entry.
      await entries(db).replaceOne({ _id, tripId: trip._id }, entry, { upsert: true });
      await trips(db).updateOne({ _id: trip._id }, { $set: { updatedAt: now() } });
      res.status(existing ? 200 : 201).json({ entry: publicEntry(entry) });
    }),
  );

  r.put(
    '/trips/:key/entries/:id',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, param(req, 'key'));
      const existing = await entries(db).findOne({ _id: param(req, 'id'), tripId: trip._id });
      if (!existing) throw new HttpError(404, 'That expense was deleted');
      const entry = {
        _id: existing._id,
        tripId: trip._id,
        ...buildEntry(bodyOf(req), trip),
        createdAt: existing.createdAt,
        updatedAt: now(),
      } as EntryDoc;
      await entries(db).replaceOne({ _id: existing._id }, entry);
      await trips(db).updateOne({ _id: trip._id }, { $set: { updatedAt: now() } });
      res.json({ entry: publicEntry(entry) });
    }),
  );

  r.delete(
    '/trips/:key/entries/:id',
    wrap(async (req, res) => {
      const db = await getDb();
      const trip = await loadTrip(db, param(req, 'key'));
      await entries(db).deleteOne({ _id: param(req, 'id'), tripId: trip._id });
      await trips(db).updateOne({ _id: trip._id }, { $set: { updatedAt: now() } });
      res.status(204).end();
    }),
  );

  // Automatic emails: invite someone to the trip, or remind them what they owe
  r.post(
    '/trips/:key/email',
    wrap(async (req, res) => {
      if (!emailEnabled()) throw new HttpError(503, 'Automatic email is not set up yet (RESEND_API_KEY is missing)');
      const db = await getDb();
      const trip = await loadTrip(db, param(req, 'key'));
      const body = bodyOf(req);
      const type = body.type === 'remind' ? 'remind' : 'invite';
      const to = trip.members.find((m) => m.id === body.memberId);
      if (!to) throw new HttpError(404, 'Person not found');
      if (!to.email) throw bad(`Add an email address for ${to.name} first`);
      const from = trip.members.find((m) => m.id === body.fromMemberId);
      const note = str(body.note, 300, 'Note');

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
      let mail: MailContent;
      if (type === 'invite') {
        mail = {
          subject: `${sender} added you to "${trip.name}" on Trip Kitty`,
          heading: `You're on the ${trip.name} trip`,
          bodyText: `Hi ${to.name},\n\n${sender} added you to "${trip.name}" on Trip Kitty, where the group splits trip costs. Open the trip to see expenses and add your own. No sign-up needed.${note ? `\n\nMessage from ${sender}: ${note}` : ''}`,
          buttonText: 'Open the trip',
        };
      } else {
        const tripEntries = await loadEntries(db, trip._id);
        const plan = settlePlan(balances(trip.members, tripEntries).net).filter((p) => p.from === to.id);
        if (!plan.length) throw bad(`${to.name} doesn't owe anything right now`);
        const nameOf = (id: MemberId) => trip.members.find((m) => m.id === id)?.name || 'someone';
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
      await trips(db).updateOne({ _id: trip._id }, { $set: { members, emailLog: { day, count: sentToday + 1 } } });
      res.json({ ok: true, trip: publicTrip({ ...trip, members }) });
    }),
  );

  // Netlify rewrites /api/* to /.netlify/functions/api/*; mount on both so either path works.
  app.use('/api', r);
  app.use('/.netlify/functions/api', r);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  const onError: ErrorRequestHandler = (err: { status?: number; expose?: boolean; type?: string; message?: string }, _req, res, _next) => {
    const dbMessage = describeDbError(err);
    if (dbMessage) {
      console.error('Database error:', (err as Error).name, err.message);
      res.status(503).json({ error: dbMessage });
      return;
    }
    const status = err.status ?? (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500 && !err.expose) console.error(err);
    res.status(status).json({ error: err.expose || status < 500 ? err.message : 'Something went wrong on the server. Try again.' });
  };
  app.use(onError);
  return app;
}
