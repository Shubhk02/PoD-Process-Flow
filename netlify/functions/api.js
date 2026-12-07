// Netlify Function: runs the POD app's API (and the password check on /ops).
// Data lives in Netlify Blobs (one JSON document, "state" in the "pod" store), so it survives
// restarts and redeploys. Each request loads the latest state, runs the route, and saves only if
// something changed. If two requests save at the same moment, the later one re-runs on fresh data.
import { getStore } from '@netlify/blobs';
import db from '../../lib/db.js';
import notify from '../../lib/notify.js';
import app from '../../lib/app.js';

const KEY = 'state';
const store = () => getStore({ name: 'pod', consistency: 'strong' });

// Load, change, save with a version check; retry on a clash.
async function transaction(fn) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const found = await store().getWithMetadata(KEY, { type: 'json' });
    const state = db.use(found ? found.data : null);
    const before = found ? JSON.stringify(state) : null;
    const result = await fn();
    const after = JSON.stringify(db.get());
    if (after === before) return result;
    const w = found
      ? await store().set(KEY, after, { onlyIfMatch: found.etag })
      : await store().set(KEY, after, { onlyIfNew: true });
    if (w.modified) return result;
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
  }
  throw new Error('Too many people saving at once, please try again');
}

// The app keeps one state object in memory, so requests in the same instance take turns.
let queueTail = Promise.resolve();
export default (request, context) => {
  const run = queueTail.then(() => handleRequest(request, context));
  queueTail = run.catch(() => {});
  return run;
};

async function handleRequest(request, context) {
  if (!process.env.BASE_URL && context?.site?.url) process.env.SITE_URL = context.site.url;
  const url = new URL(request.url);

  // The Ops page itself: check the password, then serve the static page.
  if (url.pathname.replace(/\/+$/, '') === '/ops') {
    if (!app.opsAuthorized(Object.fromEntries(request.headers))) {
      return new Response('Login required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="POD Ops"' } });
    }
    const page = await fetch(new URL('/ops.html', url));
    return new Response(page.body, { status: page.status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  const bodyText = ['POST', 'PUT'].includes(request.method) ? await request.text() : '';
  let queue = [];
  let out;
  try {
    out = await transaction(async () => {
      notify.deferSends();
      const res = await app.handle({ method: request.method, pathname: url.pathname, headers: Object.fromEntries(request.headers), readBody: async () => bodyText });
      queue = notify.takeDeferred();
      return res;
    });
  } catch (e) {
    notify.takeDeferred();
    console.error(e);
    return Response.json({ error: e.message }, { status: 503 });
  }

  // Send SMS/WhatsApp only after the change is saved, then record how each one went.
  if (queue.length) {
    await Promise.all(queue.map((q) => q.run()));
    const results = new Map(queue.map((q) => [q.entry.id, { status: q.entry.status, detail: q.entry.detail }]));
    await transaction(async () => {
      for (const m of db.get().messages) if (results.has(m.id)) Object.assign(m, results.get(m.id));
    }).catch((e) => console.error('Could not save message status', e));
    // Routes like "Resend link" return the messages; show their final status.
    if (out.headers['Content-Type'] === 'application/json' && out.status === 200) {
      const data = JSON.parse(out.body);
      if (Array.isArray(data.messages)) {
        for (const m of data.messages) if (results.has(m.id)) Object.assign(m, results.get(m.id));
        out.body = JSON.stringify(data);
      }
    }
  }
  return new Response(out.body, { status: out.status, headers: out.headers });
}

export const config = { path: ['/api/*', '/ops'] };
