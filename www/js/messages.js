// Messages between a user and the admin.
import { el, esc, toast } from './lib/ui.js';
import { rpc } from './lib/cloud.js';

export const fmtWhen = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const bubbles = (list, mine) => list.length
  ? list.map((m) => `<div class="bub ${m.sender === mine ? 'me' : 'them'}"><p>${esc(m.body)}</p><small>${esc(fmtWhen(m.created_at))}</small></div>`).join('')
  : '<p class="fine">No messages yet.</p>';

/** The user's "Contact admin" box. */
export function messageBox({ title = 'Contact admin', hint = 'Write to the admin. Replies appear here.' } = {}) {
  const c = el(`<section class="card-cream pad msgbox"><h3 class="serif">${esc(title)}</h3><p class="fine">${esc(hint)}</p>
    <div class="thread" data-th><p class="fine">Loading…</p></div>
    <form class="stack" novalidate>
      <textarea class="input" name="b" rows="3" maxlength="1000" placeholder="Type your message"></textarea>
      <button class="btn gold" type="submit">Send to admin</button>
    </form></section>`);
  const th = c.querySelector('[data-th]'), f = c.querySelector('form');
  const load = async () => {
    try { const l = await rpc('trustleaf_my_messages'); th.innerHTML = bubbles(l, 'user'); th.scrollTop = th.scrollHeight; }
    catch (x) { th.innerHTML = `<p class="fine">${esc(x.message)}</p>`; }
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = f.b.value.trim(); if (!b) return toast('Please type a message first.', 'bad');
    const btn = f.querySelector('button'); btn.disabled = true;
    try { await rpc('trustleaf_send_message', { p_body: b }); f.reset(); toast('Message sent to admin', 'ok'); await load(); }
    catch (x) { toast(x.message, 'bad'); }
    btn.disabled = false;
  };
  load();
  return c;
}
