// POD (Proof of Delivery) server for your PC. No dependencies: run with `node server.js`.
// (On Netlify the same app runs as a function: see netlify/functions/api.js.)
const http = require('http');
const db = require('./lib/db');
const notify = require('./lib/notify');
const app = require('./lib/app');

const PORT = Number(process.env.PORT || 3000);
db.load({ reset: process.argv.includes('--reset') });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const readBody = () => new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
  const out = await app.handle({ method: req.method, pathname: url.pathname, headers: req.headers, readBody });
  res.writeHead(out.status, out.headers);
  res.end(out.body);
});

server.listen(PORT, () => {
  console.log(`POD app running.  Ops dashboard: ${app.baseUrl()}/ops`);
  const p = notify.providerStatus();
  if (!p.sms || !p.whatsapp) console.log('Note: SMS/WhatsApp provider not configured; messages are logged in the Ops dashboard only.');
});
