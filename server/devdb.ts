// A tiny stand-in for MongoDB, used for local development when MONGODB_URI is not set
// (and by the tests). It supports only the calls the API makes. Data is kept in memory,
// and saved to a JSON file when one is given, so trips survive restarts of `npm run dev`.
// Never used on Netlify: production always needs a real MONGODB_URI.
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-empty-function -- async to match the driver's API */
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from 'mongodb';

type Doc = Record<string, unknown>;
type Query = Record<string, unknown>;
type Sortable = string | number;

const get = (doc: unknown, p: string): unknown => p.split('.').reduce<unknown>((o, k) => (o == null ? undefined : (o as Doc)[k]), doc);
const matches = (doc: Doc, q: Query): boolean =>
  Object.entries(q).every(([k, v]) => {
    if (k === '$or') return (v as Query[]).some((sub) => matches(doc, sub));
    if (v && typeof v === 'object' && '$exists' in v) return (get(doc, k) !== undefined) === v.$exists;
    if (v && typeof v === 'object' && '$in' in v) return (v.$in as unknown[]).includes(get(doc, k));
    return get(doc, k) === v;
  });
const clone = <T>(d: T): T => structuredClone(d);

/** Implements only the subset of the MongoDB `Db` API that server/app.ts uses. */
export function createMemoryDb(file?: string): Db {
  let store: Record<string, Doc[]> = {};
  if (file && fs.existsSync(file)) {
    try {
      store = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Doc[]>;
    } catch {
      store = {};
    }
  }
  const save = () => {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(store, null, 2));
  };

  function collection(name: string) {
    const docs = () => (store[name] ??= []);
    return {
      createIndex: async () => {},
      insertOne: async (d: Doc) => {
        docs().push(clone(d));
        save();
      },
      findOne: async (q: Query) => clone(docs().find((d) => matches(d, q)) ?? null),
      find: (q: Query) => {
        let out = docs()
          .filter((d) => matches(d, q))
          .map(clone);
        const cur = {
          sort: (spec: Record<string, 1 | -1>) => {
            const keys = Object.entries(spec);
            out.sort((a, b) => {
              for (const [k, dir] of keys) {
                const x = a[k] as Sortable;
                const y = b[k] as Sortable;
                if (x < y) return -dir;
                if (x > y) return dir;
              }
              return 0;
            });
            return cur;
          },
          limit: (n: number) => ((out = out.slice(0, n)), cur),
          toArray: async () => out,
        };
        return cur;
      },
      updateOne: async (q: Query, u: { $set?: Doc; $push?: Doc }) => {
        const d = docs().find((x) => matches(x, q));
        if (!d) return;
        Object.assign(d, clone(u.$set ?? {}));
        for (const [k, v] of Object.entries(u.$push ?? {})) d[k] = [...((d[k] as unknown[] | undefined) ?? []), clone(v)];
        save();
      },
      replaceOne: async (q: Query, n: Doc, { upsert = false } = {}) => {
        const i = docs().findIndex((x) => matches(x, q));
        if (i >= 0) docs()[i] = clone(n);
        else if (upsert) docs().push(clone(n));
        save();
      },
      deleteOne: async (q: Query) => {
        const i = docs().findIndex((x) => matches(x, q));
        if (i >= 0) docs().splice(i, 1);
        save();
      },
      deleteMany: async (q: Query) => {
        store[name] = docs().filter((x) => !matches(x, q));
        save();
      },
    };
  }
  return { collection } as unknown as Db;
}
