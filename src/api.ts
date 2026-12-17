// Small client for the Node.js API (served from /api on Netlify and in dev).
import type { BalanceQuery, EmailType, Entry, EntryInput, MemberId, MemberInput, Trip, TripBalance, TripWithEntries } from '../shared/types';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

async function request<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      // Saves run in the background, so let one finish even if the page is closed right after tapping Save.
      keepalive: method !== 'GET',
    });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection.');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data as T;
}

const k = (key: string) => `/trips/${encodeURIComponent(key)}`;

interface TripResponse {
  trip: Trip;
}
interface EntryResponse {
  entry: Entry;
}
export interface NewTrip {
  name: string;
  currency: string;
  members: MemberInput[];
}
export interface EmailRequest {
  type: EmailType;
  memberId: MemberId;
  fromMemberId: MemberId | null;
}

export const api = {
  createTrip: (trip: NewTrip) => request<TripWithEntries>('POST', '/trips', trip),
  getTrip: (key: string) => request<TripWithEntries>('GET', k(key)),
  getBalances: (trips: BalanceQuery[]) => request<{ trips: TripBalance[] }>('POST', '/balances', { trips }),
  updateTrip: (key: string, patch: Partial<Pick<Trip, 'name' | 'currency'>>) => request<TripResponse>('PATCH', k(key), patch),
  deleteTrip: (key: string) => request('DELETE', k(key)),
  addMember: (key: string, m: MemberInput) => request<TripResponse>('POST', `${k(key)}/members`, m),
  updateMember: (key: string, id: MemberId, m: MemberInput) => request<TripResponse>('PATCH', `${k(key)}/members/${id}`, m),
  removeMember: (key: string, id: MemberId) => request<TripResponse>('DELETE', `${k(key)}/members/${id}`),
  addEntry: (key: string, e: EntryInput & { id: string }) => request<EntryResponse>('POST', `${k(key)}/entries`, e),
  updateEntry: (key: string, id: string, e: EntryInput) => request<EntryResponse>('PUT', `${k(key)}/entries/${id}`, e),
  deleteEntry: (key: string, id: string) => request('DELETE', `${k(key)}/entries/${id}`),
  sendEmail: (key: string, payload: EmailRequest) => request<TripResponse & { ok: true }>('POST', `${k(key)}/email`, payload),
};

/** Message from any thrown value, for showing to the user. */
export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
