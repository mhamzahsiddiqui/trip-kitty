// A tiny stand-in for MongoDB, used for local development when MONGODB_URI is not set
// (and by the tests). It supports only the calls the API makes. Data is kept in memory,
// and saved to a JSON file when one is given, so trips survive restarts of `npm run dev`.
// Never used on Netlify: production always needs a real MONGODB_URI.
import fs from 'node:fs';
import path from 'node:path';

const get = (doc, p) => p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), doc);
const matches = (doc, q) =>
  Object.entries(q).every(([k, v]) => {
    if (k === '$or') return v.some((sub) => matches(doc, sub));
    if (v && typeof v === 'object' && '$exists' in v) return (get(doc, k) !== undefined) === v.$exists;
    return get(doc, k) === v;
  });
const clone = (d) => structuredClone(d);

export function createMemoryDb(file) {
  let store = {};
  if (file && fs.existsSync(file)) {
    try {
      store = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      store = {};
    }
  }
  const save = () => {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(store, null, 2));
  };

  function collection(name) {
    store[name] ||= [];
    const docs = () => store[name];
    return {
      createIndex: async () => {},
      insertOne: async (d) => {
        docs().push(clone(d));
        save();
      },
      findOne: async (q) => clone(docs().find((d) => matches(d, q)) ?? null),
      find: (q) => {
        let out = docs().filter((d) => matches(d, q)).map(clone);
        const cur = {
          sort: (spec) => {
            const keys = Object.entries(spec);
            out.sort((a, b) => {
              for (const [k, dir] of keys) {
                if (a[k] < b[k]) return -dir;
                if (a[k] > b[k]) return dir;
              }
              return 0;
            });
            return cur;
          },
          limit: (n) => ((out = out.slice(0, n)), cur),
          toArray: async () => out,
        };
        return cur;
      },
      updateOne: async (q, u) => {
        const d = docs().find((x) => matches(x, q));
        if (!d) return;
        Object.assign(d, clone(u.$set || {}));
        for (const [k, v] of Object.entries(u.$push || {})) d[k] = [...(d[k] || []), clone(v)];
        save();
      },
      replaceOne: async (q, n) => {
        const i = docs().findIndex((x) => matches(x, q));
        if (i >= 0) docs()[i] = clone(n);
        save();
      },
      deleteOne: async (q) => {
        const i = docs().findIndex((x) => matches(x, q));
        if (i >= 0) docs().splice(i, 1);
        save();
      },
      deleteMany: async (q) => {
        store[name] = docs().filter((x) => !matches(x, q));
        save();
      },
    };
  }
  return { collection };
}
