import { MongoClient, type Db } from 'mongodb';
import path from 'node:path';
import { createMemoryDb } from './devdb';
import type { Currency, Entry, Member } from '../shared/types';

export interface TripDoc {
  _id: string;
  key: string;
  name: string;
  currency: Currency;
  members: Member[];
  createdAt: number;
  updatedAt: number;
  emailLog?: { day: string; count: number };
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type EntryDoc = DistributiveOmit<Entry, 'id'> & { _id: string; tripId: string };

// Reuse one connection across warm serverless invocations.
let clientPromise: Promise<MongoClient> | null = null;
let indexesReady: Promise<unknown> | null = null;
let testDb: Db | null = null;

/** Tests can swap in a fake database. */
export function setDbForTests(db: Db | null) {
  testDb = db;
}

export async function getDb(): Promise<Db> {
  if (testDb) return testDb;
  if (!clientPromise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      if (process.env.NETLIFY || process.env.NODE_ENV === 'production') {
        throw Object.assign(new Error('MONGODB_URI is not set'), { status: 500, expose: true });
      }
      // Local development without Atlas: keep data in .data/dev-db.json
      const file = path.resolve(process.cwd(), '.data/dev-db.json');
      console.warn(`MONGODB_URI not set, using local file database at ${file}`);
      testDb = createMemoryDb(file);
      return testDb;
    }
    clientPromise = new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 8000 }).connect();
    clientPromise.catch(() => {
      clientPromise = null;
    });
  }
  const client = await clientPromise;
  const db = client.db(process.env.MONGODB_DB || 'tripkitty');
  if (!indexesReady) {
    indexesReady = Promise.all([
      db.collection<TripDoc>('trips').createIndex({ key: 1 }, { unique: true }),
      db.collection<EntryDoc>('entries').createIndex({ tripId: 1, date: -1 }),
    ]).catch((e: unknown) => {
      indexesReady = null;
      throw e;
    });
  }
  await indexesReady;
  return db;
}

/** For tests: drop the cached client. */
export async function closeDb() {
  if (clientPromise) {
    const c = await clientPromise.catch(() => null);
    clientPromise = null;
    indexesReady = null;
    await c?.close();
  }
}
