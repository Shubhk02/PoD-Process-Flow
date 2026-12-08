async function api(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(msg, isErr) {
  const t = document.createElement('div'); t.className = 'toast' + (isErr ? ' err' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 3200);
}
const STATUS_LABEL = { unassigned: 'Unassigned', assigned: 'To deliver', awaiting_customer: 'Waiting for customer', rejected: 'Rejected by customer', accepted: 'Enter OTP', completed: 'Delivered' };
const pill = (s) => `<span class="pill ${s}">${STATUS_LABEL[s] || s}</span>`;
const lastSeg = () => location.pathname.split('/').filter(Boolean).pop();
function modal(html) {
  const back = document.createElement('div'); back.className = 'modal-back';
  back.innerHTML = `<div class="modal">${html}</div>`;
  document.body.appendChild(back);
  return { el: back.firstChild, close: () => back.remove(), back };
}

