// Small client for the Node.js API (served from /api on Netlify and in dev).
async function request(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection.');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  return data;
}

const k = (key) => `/trips/${encodeURIComponent(key)}`;

export const api = {
  createTrip: (trip) => request('POST', '/trips', trip),
  getTrip: (key) => request('GET', k(key)),
  updateTrip: (key, patch) => request('PATCH', k(key), patch),
  deleteTrip: (key) => request('DELETE', k(key)),
  addMember: (key, m) => request('POST', `${k(key)}/members`, m),
  updateMember: (key, id, m) => request('PATCH', `${k(key)}/members/${id}`, m),
  removeMember: (key, id) => request('DELETE', `${k(key)}/members/${id}`),
  addEntry: (key, e) => request('POST', `${k(key)}/entries`, e),
  updateEntry: (key, id, e) => request('PUT', `${k(key)}/entries/${id}`, e),
  deleteEntry: (key, id) => request('DELETE', `${k(key)}/entries/${id}`),
  sendEmail: (key, payload) => request('POST', `${k(key)}/email`, payload),
};
