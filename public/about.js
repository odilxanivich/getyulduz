import { ICON } from './icons.js';
// About page: live counters and the merch waitlist.
// Product photos live in /images/merch/<file>. Replace those PNGs with real photos (same names, 4:5, e.g. 1200×1500).
// Edit names, prices and text in PRODUCTS below.
const PRODUCTS = [
  { id: 'hoodie', name: 'Hoodie', price: 349000, img: '/images/merch/hoodie.png', sizes: ['S', 'M', 'L', 'XL', 'XXL'], text: 'Qalin paxta, erkin bichim. Koʻkrakda tikilgan getYulduz yozuvi.' },
  { id: 'cap', name: 'Kepka', price: 149000, img: '/images/merch/cap.png', sizes: [], text: 'Qora kepka, oldida tikilgan yozuv. Bitta oʻlcham, sozlanadi.' },
  { id: 'case', name: 'Telefon gʻilofi', price: 119000, img: '/images/merch/case.png', sizes: [], text: 'Mat qora gʻilof. Sotuv boshlanganda modelingizni tanlaysiz.' },
];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const som = (n) => n.toLocaleString('ru-RU').replace(/\u00a0|,/g, '\u202f') + ' soʻm';
const fmt = (n) => Number(n).toLocaleString('ru-RU').replace(/\u00a0|,/g, '\u202f');
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('yulduz:' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('yulduz:' + k, JSON.stringify(v)); } catch {} },
};
$('year').textContent = new Date().getFullYear();

/* live counters (real profiles only) */
fetch('/api/stats').then((r) => r.json()).then((s) => {
  for (const dd of document.querySelectorAll('#stats [data-k]')) if (s[dd.dataset.k] != null) dd.textContent = fmt(s[dd.dataset.k]);
}).catch(() => {});

/* products */
let counts = {}, joined = store.get('joined') || {}, current = null, size = '';
function draw() {
  $('products').innerHTML = PRODUCTS.map((p) => `<article class="product">
    <figure><img src="${esc(p.img)}" alt="getYulduz ${esc(p.name)}" width="1200" height="1500" loading="lazy"><span class="badge">Tez kunda</span></figure>
    <div class="pinfo"><h3>${esc(p.name)}</h3><span class="price">${som(p.price)}</span></div>
    <p>${esc(p.text)}</p>
    <div class="pfoot"><span class="waiting">${counts[p.id] ? `${fmt(counts[p.id])} kishi kutmoqda` : 'Kutish roʻyxati ochiq'}</span>
      ${joined[p.id] ? `<button class="join" type="button" disabled>${ICON.check} Roʻyxatdasiz</button>` : `<button class="join" type="button" data-p="${p.id}">Kutish roʻyxati</button>`}</div>
  </article>`).join('');
}
async function loadCounts() {
  try { counts = (await (await fetch('/api/waitlist')).json()).counts || {}; } catch {}
  draw();
}

let tt;
function toast(m) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => (t.hidden = true), 3200); }
function drawSizes() {
  $('jSizesBox').hidden = !current.sizes.length;
  $('jSizes').innerHTML = current.sizes.map((x) => `<button type="button" data-s="${x}" aria-pressed="${x === size}">${x}</button>`).join('');
}
let lastFocus = null;
$('products').addEventListener('click', (e) => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  lastFocus = b;
  current = PRODUCTS.find((p) => p.id === b.dataset.p); size = '';
  $('joinImg').src = current.img;
  $('joinSub').textContent = `${current.name} · ${som(current.price)}`;
  $('jErr').textContent = '';
  const me = store.get('waitlistMe') || {};
  $('jName').value = me.name || ''; $('jContact').value = me.contact || '';
  drawSizes();
  $('joinModal').hidden = false; ($('jName').value ? $('jContact') : $('jName')).focus();
});
$('jSizes').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (b) { size = b.dataset.s; drawSizes(); } });
const close = () => { $('joinModal').hidden = true; lastFocus?.isConnected && lastFocus.focus(); };
$('joinModal').addEventListener('click', (e) => { if (e.target === $('joinModal') || e.target.closest('[data-close]')) close(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('joinModal').hidden) close(); });

const ERR = { name_required: 'Ismingizni yozing.', bad_contact: 'Telegram username (@ bilan) yoki telefon raqamini yozing.', size_required: 'Oʻlchamni tanlang.', slow_down: 'Juda tez. Birozdan keyin urinib koʻring.' };
$('joinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('jName').value.trim(), contact = $('jContact').value.trim();
  if (name.length < 2) return ($('jErr').textContent = ERR.name_required);
  if (contact.length < 5) return ($('jErr').textContent = ERR.bad_contact);
  if (current.sizes.length && !size) return ($('jErr').textContent = ERR.size_required);
  try {
    const r = await fetch('/api/waitlist', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ product: current.id, name, contact, size }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return ($('jErr').textContent = ERR[d.error] || 'Xatolik. Qayta urinib koʻring.');
    store.set('waitlistMe', { name, contact });
    joined[current.id] = true; store.set('joined', joined);
    close(); toast('Roʻyxatdasiz. Sotuv boshlanganda xabar beramiz.');
    loadCounts();
  } catch { $('jErr').textContent = 'Internet bilan muammo. Qayta urinib koʻring.'; }
});

draw();
loadCounts();
