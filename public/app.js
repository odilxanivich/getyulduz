// getYulduz — map of Uzbekistan where every certificate holder is a star.
const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Search matches both the old (oʻ, gʻ, sh, ch) and the new (ö, ğ, ş, ç) Uzbek Latin spellings.
const norm = (s) => String(s || '').toLowerCase().replace(/ö/g, 'o').replace(/ğ/g, 'g').replace(/ş/g, 'sh').replace(/ç/g, 'ch').replace(/[ʻʼ'`‘’]/g, '').replace(/\s+/g, ' ').trim();
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('yulduz:' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('yulduz:' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('yulduz:' + k); } catch {} },
};
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const CERT_INFO = {
  IELTS: 'International English Language Testing System — xalqaro ingliz tili imtihoni. Ball 0–9; Listening, Reading, Writing va Speaking qismlaridan iborat.',
  CEFR: 'Umumyevropa til bilish darajalari: A1 dan C2 gacha. Oʻzbekistondagi milliy multilevel imtihon natijasi shu tizimda beriladi.',
  TOEIC: 'Ish muhitidagi ingliz tili testi. Listening va Reading boʻyicha 10–990 ball.',
  TOPIK: 'Koreys tili bilish darajasi testi. 1-darajadan 6-darajagacha.',
  OTHER: 'Boshqa til sertifikati.',
};
const KIND_NAME = { IELTS: 'IELTS', CEFR: 'CEFR', TOEIC: 'TOEIC', TOPIK: 'TOPIK', OTHER: 'Boshqa' };
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const uzDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${+m[3]}-${MONTHS[+m[2] - 1]} ${m[1]}` : ''; };
// IELTS bands always with one decimal: 7 -> "7.0"
const band = (kind, v) => (v == null || v === '' ? '' : kind === 'IELTS' ? Number(v).toFixed(1) : String(v));
// "IELTS 7.5", "CEFR C1 · 68", "TOPIK 5-daraja", "TOEIC 850"
function certLabel(c) {
  if (!c) return '';
  const k = KIND_NAME[c.kind] || c.kind;
  if (c.kind === 'TOPIK') return `${k} ${c.level ? c.level + '-daraja' : band(c.kind, c.overall)}`.trim();
  if (c.level) return `${k} ${c.level}${c.overall != null ? ' · ' + band(c.kind, c.overall) : ''}`;
  return `${k} ${band(c.kind, c.overall)}`.trim();
}
const isLit = (p) => (p.certs || []).some((c) => !c.goal);
const BADGES = { first: ['🥇', 'Birinchi yulduz', 'Tumanidagi birinchi yulduz'], top10: ['🏆', 'Top 10', 'Viloyatida top 10 ichida'], club8: ['💎', '8+ klubi', 'IELTS 8.0 va undan yuqori'] };
// One random id per browser: counts "online" once per browser and allows one 👏 per profile.
function device() {
  try { let d = localStorage.getItem('device'); if (!d) { d = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('device', d); } return d; } catch { return ''; }
}

let AREAS, REGION = new Map(), DISTRICT = new Map(), RINGS = new Map();
let people = new Map();           // id -> {id,name,nickname,district,region,certs,t}
let view = { level: 'country', region: null, district: null };
let vb = [0, 0, 1000, 654];
let me = store.get('me');          // {id, token}
let admin = sessionStorage.getItem('yulduz:admin') || '';

/* ---------- api ---------- */
async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.json !== undefined) { headers['content-type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
  if (admin) headers.authorization = 'Bearer ' + admin;
  const r = await fetch(path, { ...opts, headers });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'error'), { status: r.status, code: data.error });
  return data;
}
const ERR = {
  name_required: 'Ismingizni yozing.', district_required: 'Shahar yoki tumaningizni tanlang.', bad_nickname: 'Username faqat harf, raqam, _ va . dan iborat boʻlsin.',
  slow_down: 'Juda tez. Birozdan keyin urinib koʻring.', unsupported_file: 'Bu fayl turi qabul qilinmaydi.', too_large: 'Fayl 10 MB dan katta.', not_yours: 'Bu profil sizniki emas.',
};
const errText = (e) => ERR[e.code] || 'Xatolik yuz berdi. Qayta urinib koʻring.';

let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3000); }

/* ---------- geometry ---------- */
function parseRings(d) {
  return d.split('M').filter(Boolean).map((seg) => seg.replace(/Z/g, '').split('L').map((p) => p.split(',').map(Number)));
}
function inside(rings, x, y) {
  let c = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function seeded(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
// A fixed spot for each person inside their district.
function spot(p) {
  const d = DISTRICT.get(p.district);
  if (!d) return null;
  const rings = RINGS.get(d.id), [bx, by, bw, bh] = d.b, rnd = seeded(p.id);
  for (let i = 0; i < 80; i++) {
    const x = bx + rnd() * bw, y = by + rnd() * bh;
    if (inside(rings, x, y)) return [x, y];
  }
  return d.c;
}
const pxPerUnit = () => $('map').clientWidth / vb[2] || 1;

/* ---------- drawing ---------- */
function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}
function setVB(b) {
  vb = b; $('map').setAttribute('viewBox', b.map((v) => v.toFixed(2)).join(' ')); sizeMarks();
  const zoomed = b[2] < AREAS.w - 0.5;
  $('countryGlow').classList.toggle('off', view.level !== 'country' || zoomed);
  $('map').classList.toggle('zoomed', zoomed);
  $('map').style.touchAction = zoomed ? 'none' : 'pan-y';
}
function sizeMarks() {
  const u = 1 / pxPerUnit();
  const small = $('map').clientWidth < 640 ? 0.7 : 1;
  for (const s of $('stars').children) s.setAttribute('r', (s.classList.contains('me') ? 4 : 3) * small * u);
  for (const t of $('labels').children) { t.setAttribute('font-size', (t.classList.contains('big') ? 13 : 11) * u); t.setAttribute('stroke-width', 3 * u); }
}
function fitBox([x, y, w, h], pad = 0.12, min = 0) {
  const W = AREAS.w, H = AREAS.h, aspect = W / H;
  if (w < min) { x -= (min - w) / 2; w = min; }
  if (h < min / aspect) { y -= (min / aspect - h) / 2; h = min / aspect; }
  w *= 1 + pad * 2; h *= 1 + pad * 2; x -= (w / (1 + pad * 2)) * pad; y -= (h / (1 + pad * 2)) * pad;
  if (w / h > aspect) { const nh = w / aspect; y -= (nh - h) / 2; h = nh; } else { const nw = h * aspect; x -= (nw - w) / 2; w = nw; }
  return [x, y, w, h];
}
// On wide screens the side sheet covers the right of the map: widen the view so the area sits left of it.
function leaveRoomForSheet([x, y, w, h]) {
  const r = $('mapwrap').getBoundingClientRect();
  const overlap = Math.max(0, r.right - (innerWidth - 16 - Math.min(380, innerWidth - 32)) + 12);
  const s = Math.min(0.6, overlap / r.width);
  if (!s) return [x, y, w, h];
  const w2 = w / (1 - s), h2 = w2 / (AREAS.w / AREAS.h);
  return [x, y - (h2 - h) / 2, w2, h2];
}
let anim;
function flyTo(target, ms = 650) {
  cancelAnimationFrame(anim); goal = null;
  if (reduced) { setVB(target); return afterZoom(); }
  const from = vb.slice(), t0 = performance.now();
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms), e = ease(k);
    setVB(from.map((v, i) => v + (target[i] - v) * e));
    if (k < 1) anim = requestAnimationFrame(step); else afterZoom();
  };
  anim = requestAnimationFrame(step);
}

/* ---------- free zoom: mouse wheel / trackpad, drag to move, two-finger pinch ---------- */
const MIN_W = 16;                                  // deepest zoom, in map units
let goal = null;                                   // where the smooth wheel zoom is heading
const zoomedIn = () => vb[2] < AREAS.w * 0.45;     // close enough to show every district
function clampBox([x, y, w]) {
  const W = AREAS.w, H = AREAS.h;
  w = Math.min(W, Math.max(MIN_W, w));
  const h = (w * H) / W;
  if (w >= W) return [0, 0, W, H];
  x = Math.min(W - w * 0.8, Math.max(-w * 0.2, x));
  y = Math.min(H - h * 0.8, Math.max(-h * 0.2, y));
  return [x, y, w, h];
}
function glideTo(box) {
  goal = clampBox(box);
  cancelAnimationFrame(anim);
  if (reduced) { setVB(goal); goal = null; return afterZoom(); }
  const step = () => {
    const next = vb.map((v, i) => v + (goal[i] - v) * 0.28);
    const done = next.every((v, i) => Math.abs(v - goal[i]) < goal[2] / 500);
    setVB(done ? goal : next);
    if (!done && view.level + view.region + view.district + zoomedIn() !== detailKey) refreshDetail();
    if (done) { goal = null; afterZoom(); } else anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);
}
// zoom by factor f (<1 closer, >1 further) keeping the point under (fx, fy) fixed
function zoomAround(f, fx, fy, now) {
  const b = goal || vb, W = AREAS.w, H = AREAS.h;
  const w = Math.min(W, Math.max(MIN_W, b[2] * f)), h = (w * H) / W;
  const ux = b[0] + fx * b[2], uy = b[1] + fy * b[3];
  const box = [ux - fx * w, uy - fy * h, w, h];
  if (now) { cancelAnimationFrame(anim); goal = null; setVB(clampBox(box)); } else glideTo(box);
}
function afterZoom() {
  if (vb[2] >= AREAS.w - 0.5 && view.level !== 'country') return go({ level: 'country' });  // scrolled all the way back
  refreshDetail();
}
let detailKey = '';
function refreshDetail() {
  const key = view.level + view.region + view.district + zoomedIn();
  if (key !== detailKey) { detailKey = key; drawDistricts(); }
  drawLabels();
}
const map = $('map');
map.addEventListener('wheel', (e) => {
  e.preventDefault();
  hideTip();
  let dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
  if (e.ctrlKey) dy *= 4;                           // trackpad pinch sends small deltas with ctrlKey
  dy = Math.max(-300, Math.min(300, dy));
  const r = map.getBoundingClientRect();
  zoomAround(Math.exp(dy * 0.0016), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
}, { passive: false });

const touches = new Map();
let drag = null, moved = false, pinch = 0;
map.addEventListener('pointerdown', (e) => {
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 1) { drag = { x: e.clientX, y: e.clientY, vb: vb.slice(), id: e.pointerId }; moved = false; }
  if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); drag = null; }
});
map.addEventListener('pointermove', (e) => {
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  const r = map.getBoundingClientRect();
  if (touches.size === 2 && pinch) {
    const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    zoomAround(pinch / d, ((a[0] + b[0]) / 2 - r.left) / r.width, ((a[1] + b[1]) / 2 - r.top) / r.height, true);
    pinch = d; moved = true; return;
  }
  if (!drag || vb[2] >= AREAS.w - 0.5) return;     // nothing to move at the full view
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!moved && Math.hypot(dx, dy) < 5) return;
  if (!moved) { moved = true; map.setPointerCapture(e.pointerId); map.classList.add('dragging'); hideTip(); }
  const k = drag.vb[2] / r.width;
  cancelAnimationFrame(anim); goal = null;
  setVB(clampBox([drag.vb[0] - dx * k, drag.vb[1] - dy * k, drag.vb[2]]));
});
function endPointer(e) {
  touches.delete(e.pointerId);
  if (touches.size < 2) pinch = 0;
  if (!touches.size) { if (moved) afterZoom(); drag = null; map.classList.remove('dragging'); }
}
map.addEventListener('pointerup', endPointer);
map.addEventListener('pointercancel', endPointer);
// a drag or pinch must not count as a click on a region, district or star
map.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);

function drawBase() {
  $('countryGlow').setAttribute('d', AREAS.country);
  $('countryEdge').setAttribute('d', AREAS.country);
  const g = $('regions');
  for (const r of AREAS.regions) {
    const p = el('path', { d: r.path, class: 'region', 'data-region': r.id, tabindex: 0, role: 'button', 'aria-label': r.name }, g);
    p.addEventListener('click', () => go({ level: 'region', region: r.id }));
    p.addEventListener('keydown', (e) => { if (e.key === 'Enter') go({ level: 'region', region: r.id }); });
    p.addEventListener('pointermove', (e) => tip(e, r.name, countIn('region', r.id)));
    p.addEventListener('pointerleave', hideTip);
  }
}
function districtSet() {
  if (view.level !== 'country') return AREAS.districts.filter((d) => d.r === view.region);
  return zoomedIn() ? AREAS.districts : [];
}
function drawDistricts() {
  const g = $('districts'); g.textContent = '';
  for (const d of districtSet()) {
    const p = el('path', { d: d.path, class: 'district' + (d.id === view.district ? ' on' : ''), 'data-district': d.id, tabindex: 0, role: 'button', 'aria-label': d.name }, g);
    p.addEventListener('click', (e) => { e.stopPropagation(); go({ level: 'district', region: d.r, district: d.id }); });
    p.addEventListener('keydown', (e) => { if (e.key === 'Enter') go({ level: 'district', region: d.r, district: d.id }); });
    p.addEventListener('pointermove', (e) => tip(e, d.name, countIn('district', d.id)));
    p.addEventListener('pointerleave', hideTip);
  }
}
function drawLabels() {
  const g = $('labels'); g.textContent = '';
  if (view.level === 'country' && $('map').clientWidth < 640) return;
  const inView = (a) => a.c[0] > vb[0] && a.c[0] < vb[0] + vb[2] && a.c[1] > vb[1] && a.c[1] < vb[1] + vb[3];
  const items = view.level === 'country' && !zoomedIn() ? AREAS.regions.filter((r) => r.id !== 'toshkent-sh').map((r) => [r, true])
    : districtSet().filter(inView).map((d) => [d, d.id === view.district]);
  for (const [a, big] of items) {
    const t = el('text', { x: a.c[0], y: a.c[1], class: big ? 'big' : '' }, g);
    t.textContent = a.name.replace(/ (viloyati|tumani|Respublikasi)$/, '');
  }
  sizeMarks();
}
function drawStars(flash) {
  const g = $('stars'); g.textContent = '';
  for (const p of people.values()) {
    if (!p.xy) p.xy = spot(p);
    if (!p.xy) continue;
    const c = el('circle', { cx: p.xy[0], cy: p.xy[1], r: 3, class: 'star' + (me && me.id === p.id ? ' me' : '') + (p.demo ? ' demo' : '') + (isLit(p) ? '' : ' goal'), tabindex: 0, role: 'button', 'aria-label': p.name }, g);
    c.style.animationDelay = (-(seeded(p.id)() * 4)).toFixed(2) + 's';
    c.addEventListener('click', (e) => { e.stopPropagation(); openProfile(p.id); });
    c.addEventListener('keydown', (e) => { if (e.key === 'Enter') openProfile(p.id); });
    c.addEventListener('pointermove', (e) => tip(e, p.name, null, p.nickname ? '@' + p.nickname : ''));
    c.addEventListener('pointerleave', hideTip);
  }
  if (flash) ring(flash);
  sizeMarks();
}
function pulse(districtId) {
  if (reduced) return;
  const d = DISTRICT.get(districtId); if (!d) return;
  const shapes = [document.querySelector(`#regions [data-region="${d.r}"]`), document.querySelector(`#districts [data-district="${districtId}"]`)].filter(Boolean);
  for (const s of shapes) { s.classList.remove('pulse'); void s.getBoundingClientRect(); s.classList.add('pulse'); setTimeout(() => s.classList.remove('pulse'), 3200); }
}
function ring(id) {
  const p = people.get(id);
  if (!p || !p.xy || reduced) return;
  const u = 1 / pxPerUnit();
  const r = el('circle', { cx: p.xy[0], cy: p.xy[1], r: 10 * u, class: 'ring', style: `transform-origin:${p.xy[0]}px ${p.xy[1]}px` }, $('map'));
  setTimeout(() => r.remove(), 2000);
}
function countIn(kind, id) { let n = 0; for (const p of people.values()) if (p[kind] === id) n++; return n; }
function tip(e, title, n, sub) {
  const t = $('tip'), box = $('mapwrap').getBoundingClientRect();
  t.innerHTML = `${esc(title)}${n != null ? ` <small>· ${n} kishi</small>` : ''}${sub ? ` <small>${esc(sub)}</small>` : ''}`;
  t.style.left = e.clientX - box.left + 'px'; t.style.top = e.clientY - box.top + 'px'; t.hidden = false;
}
function hideTip() { $('tip').hidden = true; }

/* ---------- navigation ---------- */
function go(next, { push = true } = {}) {
  if (tab !== 'map') showTab('map', { push: false });
  view = { level: next.level, region: next.region || null, district: next.district || null };
  hideTip();
  for (const p of $('regions').children) {
    const id = p.dataset.region;
    p.classList.toggle('dim', view.level !== 'country' && id !== view.region);
    p.classList.toggle('on', view.level !== 'country' && id === view.region);
  }
  detailKey = ''; refreshDetail();
  let box = view.level === 'country' ? [0, 0, AREAS.w, AREAS.h]
    : fitBox((view.district ? DISTRICT.get(view.district) : REGION.get(view.region)).b, view.district ? 0.35 : 0.08, view.district ? 120 : 60);
  if (view.level !== 'country' && innerWidth > 760) box = leaveRoomForSheet(box);
  flyTo(box);
  crumbs();
  if (view.level === 'region') showRegion(view.region);
  else if (view.level === 'district') showDistrict(view.district);
  else closeSheet();
  if (push) history.replaceState(null, '', view.district ? '#t/' + view.district : view.region ? '#v/' + view.region : location.pathname);
}
function crumbs() {
  const c = $('crumbs'), parts = [['country', 'Oʻzbekiston']];
  if (view.region) parts.push(['region', REGION.get(view.region).name]);
  if (view.district) parts.push(['district', DISTRICT.get(view.district).name]);
  c.innerHTML = parts.map(([lv, name], i) => i === parts.length - 1 ? `<b>${esc(name)}</b>` : `<button type="button" data-lv="${lv}">${esc(name)}</button><i>›</i>`).join('');
}
$('crumbs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-lv]'); if (!b) return;
  go(b.dataset.lv === 'country' ? { level: 'country' } : { level: 'region', region: view.region });
});
document.querySelector('[data-home]').addEventListener('click', (e) => { e.preventDefault(); closeSheet(); go({ level: 'country' }); });
$('map').addEventListener('click', (e) => {
  if (e.target === $('map') && view.level !== 'country') go(view.level === 'district' ? { level: 'region', region: view.region } : { level: 'country' });
});
addEventListener('resize', sizeMarks);

/* ---------- side sheet ---------- */
let mineOpen = false;
function markNav() {
  for (const a of document.querySelectorAll('[data-tab]')) { if (!mineOpen && a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  if (mineOpen) $('meTab').setAttribute('aria-current', 'page'); else $('meTab').removeAttribute('aria-current');
}
function openSheet(html, mine = false) { $('sheetBody').innerHTML = html; $('sheet').hidden = false; mineOpen = mine; markNav(); }
function closeSheet() { $('sheet').hidden = true; if (mineOpen) { mineOpen = false; markNav(); } }
document.querySelector('[data-close-sheet]').addEventListener('click', () => {
  closeSheet();
  if (tab === 'map' && view.level === 'district') go({ level: 'region', region: view.region });
});

function personRow(p) {
  const top = bestCert(p.certs);
  return `<li><button type="button" data-person="${esc(p.id)}"><span>${esc(p.name)}${p.nickname ? ` <small>@${esc(p.nickname)}</small>` : ''}${p.demo ? ' <small class="demo-tag">namuna</small>' : ''}</span><small>${top ? esc(top) : ''}</small></button></li>`;
}
function bestCert(certs) {
  const real = (certs || []).filter((c) => !c.goal);
  if (real.length) return certLabel(real[0]);
  const g = (certs || []).find((c) => c.goal);
  return g ? '🎯 ' + certLabel(g) : '';
}
function showRegion(id) {
  const r = REGION.get(id);
  const ds = AREAS.districts.filter((d) => d.r === id).map((d) => [d, countIn('district', d.id)]).sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name));
  const n = countIn('region', id);
  openSheet(`<h2>${esc(r.name)}</h2><p class="sub">${n} ta yulduz · ${ds.length} ta tuman va shahar</p>
    <ul class="list">${ds.map(([d, c]) => `<li><button type="button" data-district="${esc(d.id)}"><span>${esc(d.name)}</span><span class="${c ? 'n' : ''}">${c || ''}</span></button></li>`).join('')}</ul>`);
}
function showDistrict(id) {
  const d = DISTRICT.get(id);
  const list = [...people.values()].filter((p) => p.district === id).sort((a, b) => b.t - a.t);
  openSheet(`<h2>${esc(d.name)}</h2><p class="sub">${esc(REGION.get(d.r).name)} · ${list.length} ta yulduz</p>
    <button class="btn gold cta" type="button" data-belong="${esc(id)}">✦ Men shu yerdanman</button>
    ${list.length ? `<ul class="list">${list.map(personRow).join('')}</ul>` : '<p class="empty">Bu yerda hali hech kim yoʻq. Birinchi yulduz boʻling!</p>'}`);
}
$('sheet').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.district) go({ level: 'district', region: view.region, district: b.dataset.district });
  else if (b.dataset.person) openProfile(b.dataset.person);
  else if (b.dataset.belong) openAdd({ district: b.dataset.belong });
  else if (b.dataset.chip) { const i = b.parentElement.nextElementSibling; i.hidden = i.dataset.k === b.dataset.chip ? !i.hidden : false; i.dataset.k = b.dataset.chip; i.textContent = CERT_INFO[b.dataset.chip] || ''; }
  else if (b.dataset.edit) openAdd({ edit: b.dataset.edit });
  else if (b.dataset.remove) removeProfile(b.dataset.remove);
  else if (b.dataset.file) viewFile(b.dataset.file);
  else if (b.dataset.onmap) { const id = b.dataset.onmap; showTab('map'); openProfile(id); }
  else if (b.dataset.clap) clap(b);
  else if (b.dataset.card) makeCard(b.dataset.card);
  else if (b.dataset.centre) { rate.mode = 'people'; rate.centre = { id: b.dataset.centre, name: b.dataset.centreName }; rate.region = ''; rate.district = ''; showTab('rating'); ratingHash(); }
});

async function clap(b) {
  b.disabled = true; b.classList.add('done');
  try { const r = await api(`/api/profiles/${encodeURIComponent(b.dataset.clap)}/clap`, { method: 'POST', json: { d: device() } }); b.querySelector('.n').textContent = r.n; }
  catch (e) { b.disabled = false; b.classList.remove('done'); toast(errText(e)); }
}
function place(p, full) {
  const d = DISTRICT.get(p.district); if (!d) return '';
  return full ? `${d.name}, ${REGION.get(d.r).name}, Oʻzbekiston` : d.name;
}
async function openProfile(id) {
  let data;
  const headers = me && me.id === id ? { 'x-edit-token': me.token } : {};
  try { data = await api('/api/profiles/' + encodeURIComponent(id) + '?d=' + device(), { headers }); } catch { return toast('Profil topilmadi.'); }
  const p = data.profile, mine = me && me.id === p.id;
  if (tab === 'map' && view.district !== p.district) go({ level: 'district', region: p.region, district: p.district });
  const real = p.certs.filter((c) => !c.goal), goals = p.certs.filter((c) => c.goal);
  const kinds = [...new Set(real.map((c) => c.kind))];
  const files = real.filter((c) => c.file).length;
  const nick = p.nickname ? `@${esc(p.nickname)}${p.platform && p.platform !== 'other' ? ` <small style="color:var(--gray3)">· ${p.platform === 'instagram' ? 'Instagram' : 'Telegram'}</small>` : ''}` : '—';
  const regionName = REGION.get(p.region)?.name || '', districtName = DISTRICT.get(p.district)?.name || '';
  const proof = p.demo ? `<div><b>Namuna profil</b>Haqiqiy foydalanuvchi emas — sayt qanday ishlashini koʻrsatish uchun</div>`
    : !real.length ? `<div><b>🎯 Imtihonga tayyorlanmoqda</b>Natija qoʻshilganda yulduz yonadi</div>`
      : files ? `<div><b>✓ Sertifikat yuklangan</b>Fayl yopiq: faqat moderator koʻradi</div>` : `<div><b>Sertifikat fayli yoʻq</b>Ballar egasi tomonidan kiritilgan</div>`;
  const centre = p.centre ? `<dt>Markaz:</dt><dd><button class="link inline" type="button" data-centre="${esc(p.centre.id)}" data-centre-name="${esc(p.centre.name)}"${p.centre.pending ? ' disabled' : ''}>${esc(p.centre.name)}</button>${p.centre.pending ? ' <small class="muted">· tekshirilmoqda</small>' : ''}</dd>` : '';
  const scoreBox = (c) => `<div class="scores">${[['Umumiy', c.level ? `${c.level}${c.overall != null ? ' · ' + band(c.kind, c.overall) : ''}` : band(c.kind, c.overall)], ['L', c.l], ['R', c.r], ['W', c.w], ['S', c.s]]
    .filter(([, v], i) => i === 0 || v != null).slice(0, 5).map(([k, v]) => `<div><b>${esc(v || v === 0 ? (k === 'Umumiy' ? v : band(c.kind, v)) : '—')}</b>${esc(k === 'Umumiy' ? (KIND_NAME[c.kind] || c.kind) : k)}</div>`).join('')}</div>`;
  openSheet(`<div class="pcard">
    <div class="proof">${proof}</div>
    ${p.badges && p.badges.length ? `<div class="badges">${p.badges.map((b) => `<span class="badge" title="${esc(BADGES[b][2])}">${BADGES[b][0]} ${esc(BADGES[b][1])}</span>`).join('')}</div>` : ''}
    <dl><dt>Ism:</dt><dd>${esc(p.name)}</dd><dt>Nickname:</dt><dd>${nick}</dd><dt>Joylashuv:</dt><dd>${esc(place(p, p.full))}${tab !== 'map' ? ` <button class="link" type="button" data-onmap="${esc(p.id)}">Xaritada →</button>` : ''}</dd>${centre}</dl>
    <div class="sep"></div>
    ${real.length ? `<div class="certs">${kinds.map((k) => `<button class="chip" type="button" data-chip="${esc(k)}">${esc(KIND_NAME[k] || k)}</button>`).join('')}</div><p class="info" hidden></p>${real.map(scoreBox).join('')}` : ''}
    ${goals.length ? `<div class="goals">${goals.map((g) => `<div class="goalrow">🎯 Maqsad: <b>${esc(certLabel(g))}</b>${g.date ? ` · <span>${esc(uzDate(g.date))}</span>` : ''}</div>`).join('')}</div>` : ''}
    ${!real.length && !goals.length ? '<p class="info">Hali sertifikat qoʻshilmagan.</p>' : ''}
    ${data.stats.length ? `<div class="stats"><h3>STATISTIKA</h3>${data.stats.map((s) => `
      <div class="stat"><span>${esc(districtName)}: ${esc(KIND_NAME[s.kind] || s.kind)}</span><b>${s.district.rank} / ${s.district.of}</b></div>
      <div class="stat"><span>${esc(regionName)}: ${esc(KIND_NAME[s.kind] || s.kind)}</span><b>${s.region.rank} / ${s.region.of}</b></div>
      <div class="stat"><span>Oʻzbekiston: ${esc(KIND_NAME[s.kind] || s.kind)}</span><b>${s.country.rank} / ${s.country.of}</b></div>`).join('')}</div>` : ''}
  </div>
  <div class="social">
    <button class="btn clap${p.clapped ? ' done' : ''}" type="button" data-clap="${esc(p.id)}"${p.clapped || mine ? ' disabled' : ''} aria-label="Tabriklash">👏 <span class="n">${p.claps}</span></button>
    <button class="btn" type="button" data-card="${esc(p.id)}">📸 ${mine ? 'Kartamni ulashish' : 'Ulashish'}</button>
  </div>
  ${mine || admin ? `<div class="mine">${mine ? `<button class="btn" type="button" data-edit="${esc(p.id)}">Tahrirlash</button>` : ''}${admin && files ? `<button class="btn" type="button" data-file="${esc(p.id)}">Faylni koʻrish</button>` : ''}<button class="btn danger" type="button" data-remove="${esc(p.id)}">Oʻchirish</button></div>` : ''}`, mine);
}
async function removeProfile(id) {
  if (!$('sheet').querySelector('.mine').dataset.sure) {
    $('sheet').querySelector('.mine').dataset.sure = '1';
    return toast('Oʻchirish uchun yana bir marta bosing.');
  }
  try {
    await api('/api/profiles/' + id, { method: 'DELETE', headers: me && me.id === id ? { 'x-edit-token': me.token } : {} });
    if (me && me.id === id) { me = null; store.del('me'); updateMe(); }
    people.delete(id); drawStars(); closeSheet(); toast('Profil oʻchirildi.');
  } catch (e) { toast(errText(e)); }
}
async function viewFile(profileId) {
  try {
    const { files } = await api(`/api/admin/profiles/${profileId}/files`);
    if (!files.length) return toast('Fayl yoʻq.');
    for (const f of files) {
      const r = await fetch('/api/admin/uploads/' + f.id, { headers: { authorization: 'Bearer ' + admin } });
      window.open(URL.createObjectURL(await r.blob()), '_blank', 'noopener');
    }
  } catch (e) { toast(errText(e)); }
}

/* ---------- search ---------- */
let hits = [];
$('q').addEventListener('input', () => {
  const s = norm($('q').value);
  const box = $('results');
  if (s.length < 2) { box.hidden = true; return; }
  const ppl = [...people.values()].filter((p) => norm(p.name).includes(s) || norm(p.nickname).includes(s)).slice(0, 8)
    .map((p) => ({ k: '✦', t: p.name + (p.nickname ? ' @' + p.nickname : ''), s: DISTRICT.get(p.district)?.name || '', go: () => openProfile(p.id) }));
  const places = [...AREAS.regions.map((r) => ({ a: r, region: true })), ...AREAS.districts.map((d) => ({ a: d }))]
    .filter(({ a }) => norm(a.name).includes(s)).slice(0, 8)
    .map(({ a, region }) => ({ k: '⌖', t: a.name, s: region ? 'viloyat' : REGION.get(a.r).name, go: () => go(region ? { level: 'region', region: a.id } : { level: 'district', region: a.r, district: a.id }) }));
  hits = [...ppl, ...places];
  box.innerHTML = hits.length ? hits.map((h, i) => `<button type="button" role="option" data-i="${i}"><span class="k">${h.k}</span><span>${esc(h.t)}<br><small>${esc(h.s)}</small></span></button>`).join('') : '<p class="empty" style="padding:8px 12px">Hech narsa topilmadi.</p>';
  box.hidden = false;
});
$('results').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; hits[+b.dataset.i].go(); $('results').hidden = true; $('q').value = ''; });
$('q').addEventListener('keydown', (e) => { if (e.key === 'Enter' && hits[0]) { e.preventDefault(); hits[0].go(); $('results').hidden = true; $('q').value = ''; } if (e.key === 'Escape') $('results').hidden = true; });
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) $('results').hidden = true; });

/* ---------- add / edit flow ---------- */
const add = { step: 1, certs: [], district: null, platform: '', edit: null, centre: null };
function goalBlock(c, i) {
  const levelOpts = c.kind === 'CEFR' ? ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] : c.kind === 'TOPIK' ? ['', '1', '2', '3', '4', '5', '6'] : null;
  return `<div class="cert goal" data-ci="${i}">
    <header><b class="goaltag">🎯 Maqsad</b><select data-f="kind" aria-label="Sertifikat turi">${['IELTS', 'CEFR', 'TOEIC', 'TOPIK'].map((k) => `<option value="${k}"${k === c.kind ? ' selected' : ''}>${k}</option>`).join('')}</select>
      <button class="link" type="button" data-drop-cert="${i}" style="color:var(--bad)">Olib tashlash</button></header>
    <div class="grid2">
      ${levelOpts ? `<label>Maqsad daraja<select data-f="level">${levelOpts.map((l) => `<option${l === (c.level || '') ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`
        : `<label>Maqsad ball<input data-f="overall" inputmode="decimal" value="${esc(c.overall ?? '')}" placeholder="${c.kind === 'TOEIC' ? '850' : '7.0'}"></label>`}
      <label>Imtihon sanasi<input data-f="date" type="date" value="${esc(c.date || '')}"></label>
    </div>
    <small class="hint">Xaritada xira yulduz boʻlasiz. Natijani qoʻshganingizda yulduzingiz yonadi.</small></div>`;
}
function certBlock(c, i) {
  if (c.goal) return goalBlock(c, i);
  const fields = c.kind === 'IELTS' || c.kind === 'OTHER' ? [['overall', 'Umumiy'], ['l', 'Listening'], ['r', 'Reading'], ['w', 'Writing'], ['s', 'Speaking']]
    : c.kind === 'TOEIC' ? [['overall', 'Jami'], ['l', 'Listening'], ['r', 'Reading']]
    : [['overall', 'Ball']];
  const levelOpts = c.kind === 'CEFR' ? ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] : c.kind === 'TOPIK' ? ['', '1', '2', '3', '4', '5', '6'] : null;
  return `<div class="cert" data-ci="${i}">
    <header><select data-f="kind" aria-label="Sertifikat turi">${Object.keys(KIND_NAME).map((k) => `<option value="${k}"${k === c.kind ? ' selected' : ''}>${KIND_NAME[k]}</option>`).join('')}</select>
      ${c.ai ? '<span class="tag">AI oʻqidi — tekshiring</span>' : ''}<button class="link" type="button" data-drop-cert="${i}" style="color:var(--bad)">Olib tashlash</button></header>
    ${levelOpts ? `<label>Daraja<select data-f="level">${levelOpts.map((l) => `<option${l === (c.level || '') ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
    <div class="${fields.length > 2 ? 'grid4' : 'grid2'}">${fields.map(([k, l]) => `<label>${l}<input data-f="${k}" inputmode="decimal" value="${esc(c[k] ?? '')}"></label>`).join('')}
    <label>Sana<input data-f="date" type="date" value="${esc(c.date || '')}"></label></div></div>`;
}
function drawCerts() { $('certs').innerHTML = add.certs.map(certBlock).join(''); if (add.step === 1) $('next').textContent = add.certs.length ? 'Davom etish' : 'Sertifikatsiz davom etish'; }
$('certs').addEventListener('change', (e) => {
  const box = e.target.closest('[data-ci]'); if (!box) return;
  const c = add.certs[+box.dataset.ci], f = e.target.dataset.f;
  c[f] = e.target.value;
  if (f === 'kind') drawCerts();
});
$('certs').addEventListener('click', (e) => { const b = e.target.closest('[data-drop-cert]'); if (b) { add.certs.splice(+b.dataset.dropCert, 1); drawCerts(); } });
$('manualCert').addEventListener('click', () => { add.certs.push({ kind: 'IELTS' }); drawCerts(); });
$('goalCert').addEventListener('click', () => {
  const used = new Set(add.certs.filter((c) => c.goal).map((c) => c.kind));
  const kind = ['IELTS', 'CEFR', 'TOEIC', 'TOPIK'].find((k) => !used.has(k));
  if (!kind) return toast('Har bir imtihon uchun bitta maqsad.');
  add.certs.push({ kind, goal: true }); drawCerts(); stepTo(1);
});

// Images are resized (and AVIF converted to JPEG) in the browser before upload.
async function prepare(file) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && /^image\/(jpeg|png|webp)$/.test(file.type) && file.size < 4e6) return file;
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob((b) => ok(b || file), 'image/jpeg', 0.9));
  } catch { return file; }
}
async function upload(file) {
  if (file.size > 10 * 1024 * 1024) return toast(ERR.too_large);
  const note = $('scanNote'); note.hidden = false; note.className = 'note busy'; note.textContent = 'Yuklanmoqda va oʻqilmoqda…';
  try {
    const body = await prepare(file);
    const r = await api('/api/scan', { method: 'POST', body, headers: { 'content-type': body.type || 'application/octet-stream' } });
    note.className = 'note';
    if (r.notCertificate) note.textContent = 'Bu fayl til sertifikatiga oʻxshamaydi. Ballarni qoʻlda kiriting.';
    else if (r.fields) note.textContent = 'Tayyor! Maʼlumotlarni tekshirib chiqing.';
    else note.textContent = r.ai ? 'Faylni oʻqib boʻlmadi. Ballarni qoʻlda kiriting.' : 'Fayl saqlandi. Ballarni kiriting.';
    const f = r.fields || {};
    add.certs.push({ upload: r.upload, ai: !!r.fields, kind: f.kind && KIND_NAME[f.kind] ? f.kind : 'IELTS', overall: f.overall, l: f.listening, r: f.reading, w: f.writing, s: f.speaking, level: f.level, date: f.test_date });
    drawCerts();
  } catch (e) { note.className = 'note'; note.textContent = errText(e); }
}
$('file').addEventListener('change', () => { const f = $('file').files[0]; if (f) upload(f); $('file').value = ''; });
const drop = $('drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
drop.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) upload(f); });

$('fPlatform').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; add.platform = add.platform === b.dataset.v ? '' : b.dataset.v; drawPlatform(); });
function drawPlatform() { for (const b of $('fPlatform').children) b.setAttribute('aria-checked', b.dataset.v === add.platform); }

/* learning centre picker: approved list + "add new" (waits for admin approval) */
let centreT, centreHits = [];
function drawCentre() {
  const c = add.centre;
  $('centreChosen').hidden = !c;
  $('fCentre').hidden = !!c;
  $('centreList').hidden = !!c;
  if (c) $('centreChosen').innerHTML = `<b>${esc(c.name)}</b>${c.region ? ` <small style="display:inline">· ${esc(REGION.get(c.region)?.name || '')}</small>` : ''}
    <small>${c.id ? (c.pending ? 'Tekshirilmoqda — tasdiqlangach profilda koʻrinadi' : 'Markaz reytingida hisoblanasiz') : 'Yangi markaz — moderator tasdiqlagach koʻrinadi'}</small>
    <button class="link" type="button" id="centreClear">Oʻzgartirish</button>`;
}
async function searchCentres() {
  const s = $('fCentre').value.trim();
  if (s.length < 2) { $('centreList').innerHTML = ''; return; }
  let list = [];
  try { list = (await api('/api/centres?q=' + encodeURIComponent(s))).centres; } catch {}
  if ($('fCentre').value.trim() !== s) return;
  centreHits = list;
  const exact = list.some((c) => norm(c.name) === norm(s));
  $('centreList').innerHTML = list.map((c, i) => `<button type="button" data-ci="${i}">${esc(c.name)}<br><small>${esc(REGION.get(c.region)?.name || '')} · ${c.students} ta oʻquvchi</small></button>`).join('') +
    (exact ? '' : `<button type="button" data-new="1">+ “${esc(s)}” — yangi markaz qoʻshish<br><small>Roʻyxatda yoʻq boʻlsa. Moderator tekshiradi.</small></button>`);
}
$('fCentre').addEventListener('input', () => { clearTimeout(centreT); centreT = setTimeout(searchCentres, 250); });
$('centreList').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.new) add.centre = { name: $('fCentre').value.trim().slice(0, 60) };
  else { const c = centreHits[+b.dataset.ci]; add.centre = { id: c.id, name: c.name, region: c.region }; }
  drawCentre();
});
$('centreChosen').addEventListener('click', (e) => { if (e.target.id === 'centreClear') { add.centre = null; $('fCentre').value = ''; $('centreList').innerHTML = ''; drawCentre(); $('fCentre').focus(); } });

function drawPlaces() {
  const s = norm($('fPlace').value);
  const list = AREAS.districts.filter((d) => !s || norm(d.name).includes(s) || norm(REGION.get(d.r).name).includes(s)).slice(0, s ? 30 : 12);
  $('places').innerHTML = list.map((d) => `<button type="button" data-d="${esc(d.id)}">${esc(d.name)}<br><small>${esc(REGION.get(d.r).name)}</small></button>`).join('');
}
function drawChosen() {
  const d = add.district && DISTRICT.get(add.district);
  $('chosen').hidden = !d;
  if (d) $('chosen').innerHTML = `<b>${esc(d.name)}</b><small>Profilda: ${esc($('fFull').checked ? `${d.name}, ${REGION.get(d.r).name}, Oʻzbekiston` : d.name)}</small>`;
}
$('fPlace').addEventListener('input', drawPlaces);
$('places').addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (b) { add.district = b.dataset.d; drawChosen(); } });
$('fFull').addEventListener('change', drawChosen);

function stepTo(n) {
  add.step = n;
  for (const s of document.querySelectorAll('#addForm [data-step]')) s.hidden = +s.dataset.step !== n;
  for (const li of document.querySelectorAll('.steps li')) li.classList.toggle('on', +li.dataset.s <= Math.min(n, 3));
  $('back').hidden = n === 1 || n === 4;
  $('next').textContent = n === 3 ? (add.edit ? 'Saqlash' : 'Xaritaga qoʻshish ✦') : n === 4 ? 'Xaritada koʻrish' : n === 1 && !add.certs.length ? 'Sertifikatsiz davom etish' : 'Davom etish';
  $('addErr').textContent = '';
  if (n === 3) { drawPlaces(); drawChosen(); }
}
async function openAdd({ district, edit } = {}) {
  Object.assign(add, { step: 1, certs: [], district: district || null, platform: '', edit: edit || null, centre: null });
  $('fName').value = ''; $('fNick').value = ''; $('fPlace').value = ''; $('fFull').checked = true; $('scanNote').hidden = true;
  $('fCentre').value = ''; $('centreList').innerHTML = '';
  if (edit && me && me.id === edit) {
    try {
      const { profile: p } = await api('/api/profiles/' + edit, { headers: { 'x-edit-token': me.token } });
      Object.assign(add, { district: p.district, platform: p.platform, centre: p.centre, certs: p.certs.map((c) => ({ id: c.id, kind: c.kind, overall: c.overall, l: c.l, r: c.r, w: c.w, s: c.s, level: c.level, date: c.date, kept: c.file, goal: c.goal })) });
      $('fName').value = p.name; $('fNick').value = p.nickname; $('fFull').checked = p.full;
    } catch { return toast('Profil topilmadi.'); }
  }
  drawCerts(); drawPlatform(); drawCentre(); stepTo(1);
  $('addModal').hidden = false;
}
// The gold button: "add yourself" before you have a profile, "my profile" after.
function updateMe() {
  for (const b of document.querySelectorAll('[data-me-action]')) {
    const lbl = b.querySelector('.lbl');
    if (lbl) lbl.textContent = me ? 'Profilim' : 'Qoʻshish';
    else b.textContent = me ? '✦ Mening profilim' : '✦ Yulduzingizni qoʻshing';
    b.classList.toggle('has-me', !!me);
  }
}
for (const b of document.querySelectorAll('[data-me-action]')) b.addEventListener('click', () => (me ? openProfile(me.id) : openAdd()));
$('back').addEventListener('click', () => stepTo(Math.max(1, add.step - 1)));
for (const b of document.querySelectorAll('[data-close-modal]')) b.addEventListener('click', () => (b.closest('.modal').hidden = true));
addEventListener('keydown', (e) => { if (e.key === 'Escape') for (const m of document.querySelectorAll('.modal')) m.hidden = true; });

$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('addErr'); err.textContent = '';
  if (add.step === 1) {
    for (const c of add.certs) if ((c.overall === '' || c.overall == null) && !c.level) return (err.textContent = c.goal ? 'Maqsad ball yoki darajasini kiriting.' : 'Har bir sertifikat uchun ball yoki darajani kiriting.');
    return stepTo(2);
  }
  if (add.step === 2) {
    if ($('fName').value.trim().length < 2) return (err.textContent = ERR.name_required);
    const nick = $('fNick').value.trim().replace(/^@+/, '');
    if (nick && !/^[A-Za-z0-9_.]{2,32}$/.test(nick)) return (err.textContent = ERR.bad_nickname);
    return stepTo(3);
  }
  if (add.step === 3) {
    if (!add.district) return (err.textContent = ERR.district_required);
    const body = {
      name: $('fName').value.trim(), nickname: $('fNick').value.trim().replace(/^@+/, ''), platform: add.platform, district: add.district, full: $('fFull').checked,
      certificates: add.certs.map((c) => ({ kind: c.kind, overall: c.overall, l: c.l, r: c.r, w: c.w, s: c.s, level: c.level, date: c.date, upload: c.upload, id: c.id, goal: !!c.goal })),
      centre: add.centre ? (add.centre.id ? { id: add.centre.id } : { name: add.centre.name }) : null,
    };
    $('next').disabled = true;
    try {
      if (add.edit) {
        const r = await api('/api/profiles/' + add.edit, { method: 'PUT', json: body, headers: { 'x-edit-token': me.token } });
        upsert(r.profile); $('addModal').hidden = true; toast('Saqlandi.'); openProfile(add.edit);
      } else {
        const r = await api('/api/profiles', { method: 'POST', json: body });
        me = { id: r.id, token: r.token }; store.set('me', me); updateMe();
        upsert(r.profile, true);
        $('editLink').value = `${location.origin}/#edit=${r.id}.${r.token}`;
        stepTo(4);
      }
    } catch (e2) { err.textContent = errText(e2); }
    finally { $('next').disabled = false; }
    return;
  }
  if (add.step === 4) { $('addModal').hidden = true; openProfile(me.id); }
});
$('doneCard').addEventListener('click', () => { if (!me) return; $('addModal').hidden = true; openProfile(me.id); makeCard(me.id); });
$('copyLink').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('editLink').value); toast('Nusxa olindi.'); } catch { $('editLink').select(); } });

/* ---------- people + live ---------- */
function upsert(p, flash) {
  const old = people.get(p.id);
  people.set(p.id, { id: p.id, name: p.name, nickname: p.nickname, district: p.district, region: p.region, certs: p.certs || [], t: p.t || Date.now(), demo: !!p.demo, xy: old && old.district === p.district ? old.xy : null });
  drawStars(flash ? p.id : null);
  liveStats();
}
let online = 0;
function liveStats() { $('liveStats').textContent = `${online} onlayn · ${people.size} yulduz`; }
const phone = matchMedia('(max-width: 820px)');
function feed(html) {
  const li = document.createElement('li'); li.innerHTML = html;
  if (phone.matches && tab === 'map') toast('✦ ' + li.textContent); // the panel is hidden on phones
  $('feed').prepend(li);
  while ($('feed').children.length > 4) $('feed').lastChild.remove();
}
function connect() {
  const d = device();
  const es = new EventSource('/api/live' + (d ? '?d=' + d : ''));
  es.addEventListener('online', (e) => { online = JSON.parse(e.data).n; liveStats(); });
  es.addEventListener('star', (e) => {
    const p = JSON.parse(e.data);
    ratingSoon();
    if (!people.has(p.id)) {
      upsert(p, true); pulse(p.district);
      const place = DISTRICT.get(p.district)?.name || '';
      const real = (p.certs || []).find((c) => !c.goal), goal = (p.certs || []).find((c) => c.goal);
      feed(real ? `<em>${esc(place)}dan</em> yangi <b>${esc(certLabel(real))}</b> · ${esc(p.name)}`
        : goal ? `<em>${esc(place)}dan</em> yangi maqsad: <b>${esc(certLabel(goal))}</b> · ${esc(p.name)}`
          : `<em>${esc(place)}dan</em> yangi yulduz · <b>${esc(p.name)}</b>`);
    }
  });
  es.addEventListener('star-update', (e) => {
    const p = JSON.parse(e.data);
    upsert(p, p.lit); ratingSoon();
    if (p.lit) {
      pulse(p.district);
      const real = (p.certs || []).find((c) => !c.goal);
      feed(`<em>${esc(DISTRICT.get(p.district)?.name || '')}da</em> yulduz yondi: <b>${esc(certLabel(real))}</b> · ${esc(p.name)}`);
    }
  });
  es.addEventListener('clap', (e) => {
    const { id, n } = JSON.parse(e.data);
    const b = $('sheet').querySelector(`[data-clap="${CSS.escape(id)}"] .n`);
    if (b && !$('sheet').hidden) b.textContent = n;
  });
  es.addEventListener('star-gone', (e) => { people.delete(JSON.parse(e.data).id); drawStars(); liveStats(); ratingSoon(); });
  es.onerror = () => { $('liveStats').textContent = 'qayta ulanmoqda…'; };
  es.onopen = () => ratingSoon();
}

/* ---------- shareable rank card (1080×1920, Instagram/Telegram story size) ---------- */
let fontsReady = null;
function loadFonts() {
  return (fontsReady ||= Promise.all([400, 600, 700].map((w) => new FontFace('CardInter', `url(/fonts/inter-${w}.woff2)`, { weight: String(w) }).load()
    .then((f) => document.fonts.add(f)).catch(() => {}))));
}
function fitText(ctx, str, weight, size, maxW) {
  let s = size;
  do { ctx.font = `${weight} ${s}px CardInter, system-ui, sans-serif`; s -= 2; } while (ctx.measureText(str).width > maxW && s > 20);
}
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
async function drawCard(data) {
  await loadFonts();
  const p = data.profile, W = 1080, H = 1920;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const GOLD = '#ffd36b', INK = '#eef1f6', MUTE = '#8f98ab';
  // background + quiet star field
  const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0a0e1c'); bg.addColorStop(1, '#05060a');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(820, 260, 0, 820, 260, 700); glow.addColorStop(0, 'rgba(76,99,255,.22)'); glow.addColorStop(1, 'rgba(76,99,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  const rnd = seeded('card' + p.id);
  for (let i = 0; i < 140; i++) { ctx.globalAlpha = 0.15 + rnd() * 0.5; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(rnd() * W, rnd() * H, rnd() * 1.8 + 0.4, 0, 7); ctx.fill(); }
  ctx.globalAlpha = 1; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  // logo
  ctx.font = '700 54px CardInter, system-ui, sans-serif';
  const wGet = ctx.measureText('get').width, wY = ctx.measureText('Yulduz').width, total = 62 + wGet + wY;
  let x = (W - total) / 2;
  ctx.textAlign = 'left'; ctx.fillStyle = GOLD; ctx.shadowColor = GOLD; ctx.shadowBlur = 18; ctx.fillText('✦', x, 120); ctx.shadowBlur = 0;
  ctx.fillStyle = INK; ctx.fillText('get', x + 62, 120); ctx.fillStyle = GOLD; ctx.fillText('Yulduz', x + 62 + wGet, 120);
  ctx.textAlign = 'center';
  // map of Uzbekistan with the person's district lit
  const S = 0.94, ox = (W - AREAS.w * S) / 2, oy = 180;
  ctx.save(); ctx.translate(ox, oy); ctx.scale(S, S);
  ctx.lineJoin = 'round';
  for (const r of AREAS.regions) { const path = new Path2D(r.path); ctx.fillStyle = '#0d1220'; ctx.fill(path); ctx.strokeStyle = '#2b3550'; ctx.lineWidth = 1.4 / S; ctx.stroke(path); }
  const d = DISTRICT.get(p.district);
  if (d) {
    const dp = new Path2D(d.path);
    ctx.fillStyle = 'rgba(255,211,107,.35)'; ctx.shadowColor = GOLD; ctx.shadowBlur = 30; ctx.fill(dp); ctx.shadowBlur = 0;
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2 / S; ctx.stroke(dp);
  }
  ctx.strokeStyle = 'rgba(201,210,255,.6)'; ctx.lineWidth = 2 / S; ctx.stroke(new Path2D(AREAS.country));
  const xy = people.get(p.id)?.xy || spot(p);
  if (xy) { ctx.fillStyle = '#fff6d8'; ctx.shadowColor = GOLD; ctx.shadowBlur = 26; ctx.beginPath(); ctx.arc(xy[0], xy[1], 7 / S, 0, 7); ctx.fill(); ctx.shadowBlur = 0; }
  ctx.restore();
  // who and where
  const districtName = d ? d.name : '', regionName = d ? REGION.get(d.r).name : '';
  ctx.fillStyle = INK; fitText(ctx, p.name, 700, 76, 960); ctx.fillText(p.name, W / 2, 900);
  ctx.fillStyle = MUTE; fitText(ctx, `${districtName}, ${regionName}`, 400, 38, 960); ctx.fillText(`${districtName}, ${regionName}`, W / 2, 958);
  // the headline number
  const real = p.certs.filter((c) => !c.goal), goal = p.certs.find((c) => c.goal);
  const order = ['IELTS', 'CEFR', 'TOEIC', 'TOPIK', 'OTHER'];
  const stat = [...data.stats].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))[0];
  if (stat) {
    const cert = real.filter((c) => c.kind === stat.kind).sort((a, b) => (b.overall ?? 0) - (a.overall ?? 0))[0];
    ctx.fillStyle = GOLD; ctx.shadowColor = 'rgba(255,211,107,.45)'; ctx.shadowBlur = 40;
    ctx.font = '700 230px CardInter, system-ui, sans-serif'; ctx.fillText('#' + stat.district.rank, W / 2, 1210); ctx.shadowBlur = 0;
    ctx.fillStyle = INK; fitText(ctx, `${stat.kind} · ${districtName}da`, 600, 46, 980); ctx.fillText(`${stat.kind} · ${districtName}da`, W / 2, 1282);
    ctx.fillStyle = MUTE; const line = `#${stat.region.rank} ${regionName}da  ·  #${stat.country.rank} Oʻzbekistonda`;
    fitText(ctx, line, 400, 38, 980); ctx.fillText(line, W / 2, 1346);
    if (cert) {
      const parts = [['L', cert.l], ['R', cert.r], ['W', cert.w], ['S', cert.s]].filter(([, v]) => v != null).map(([k, v]) => `${k} ${band(cert.kind, v)}`).join('   ');
      const main = certLabel(cert);
      ctx.font = '700 58px CardInter, system-ui, sans-serif';
      const pw = Math.min(980, Math.max(ctx.measureText(main).width, (ctx.font = '400 32px CardInter, system-ui, sans-serif', ctx.measureText(parts).width)) + 120);
      roundRect(ctx, (W - pw) / 2, 1400, pw, parts ? 160 : 112, 32); ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,211,107,.45)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = GOLD; ctx.font = '700 58px CardInter, system-ui, sans-serif'; ctx.fillText(main, W / 2, 1476);
      if (parts) { ctx.fillStyle = MUTE; ctx.font = '400 32px CardInter, system-ui, sans-serif'; ctx.fillText(parts, W / 2, 1530); }
    }
  } else if (goal) {
    ctx.fillStyle = MUTE; ctx.font = '600 44px CardInter, system-ui, sans-serif'; ctx.fillText('MAQSAD', W / 2, 1090);
    ctx.fillStyle = GOLD; ctx.shadowColor = 'rgba(255,211,107,.45)'; ctx.shadowBlur = 40; fitText(ctx, certLabel(goal), 700, 150, 980); ctx.fillText(certLabel(goal), W / 2, 1250); ctx.shadowBlur = 0;
    if (goal.date) { ctx.fillStyle = INK; ctx.font = '400 42px CardInter, system-ui, sans-serif'; ctx.fillText(`Imtihon: ${uzDate(goal.date)}`, W / 2, 1330); }
    ctx.fillStyle = MUTE; ctx.font = '400 34px CardInter, system-ui, sans-serif'; ctx.fillText('Natija chiqqanda yulduzim yonadi ✦', W / 2, 1400);
  } else {
    ctx.fillStyle = GOLD; ctx.font = '700 120px CardInter, system-ui, sans-serif'; ctx.fillText('✦', W / 2, 1220);
    ctx.fillStyle = INK; ctx.font = '600 46px CardInter, system-ui, sans-serif'; ctx.fillText(`${districtName} yulduzi`, W / 2, 1300);
  }
  // badges
  const bs = (p.badges || []).map((b) => `${BADGES[b][0]} ${BADGES[b][1]}`);
  if (bs.length) {
    ctx.font = '600 32px CardInter, system-ui, sans-serif';
    const ws = bs.map((b) => ctx.measureText(b).width + 48), gap = 16, tw = ws.reduce((a, b) => a + b, 0) + gap * (bs.length - 1);
    let bx = (W - tw) / 2;
    bs.forEach((b, i) => {
      roundRect(ctx, bx, 1610, ws[i], 64, 32); ctx.fillStyle = 'rgba(255,211,107,.12)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,211,107,.5)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = INK; ctx.fillText(b, bx + ws[i] / 2, 1653); bx += ws[i] + gap;
    });
  }
  // footer
  ctx.fillStyle = GOLD; ctx.font = '700 58px CardInter, system-ui, sans-serif'; ctx.fillText('getyulduz.uz', W / 2, 1800);
  ctx.fillStyle = MUTE; ctx.font = '400 34px CardInter, system-ui, sans-serif'; ctx.fillText('Sen ham xaritaga qoʻshil', W / 2, 1852);
  return cv;
}
let cardUrl = null, cardFile = null;
async function makeCard(id) {
  $('cardModal').hidden = false; $('cardImg').hidden = true; $('cardNote').hidden = false; $('cardNote').textContent = 'Tayyorlanmoqda…';
  for (const b of $('cardModal').querySelectorAll('.cardbtns > *')) b.hidden = true;
  let data;
  try { data = await api('/api/profiles/' + encodeURIComponent(id)); } catch { $('cardNote').textContent = 'Profil topilmadi.'; return; }
  const cv = await drawCard(data);
  const blob = await new Promise((ok) => cv.toBlob(ok, 'image/png'));
  if (!blob) { $('cardNote').textContent = 'Rasmni yaratib boʻlmadi.'; return; }
  if (cardUrl) URL.revokeObjectURL(cardUrl);
  cardUrl = URL.createObjectURL(blob);
  cardFile = new File([blob], 'getyulduz.png', { type: 'image/png' });
  const p = data.profile, s = data.stats[0], d = DISTRICT.get(p.district);
  const link = `${location.origin}/#p/${p.id}`;
  const text = s ? `#${s.district.rank} ${s.kind} — ${d ? d.name : ''}da ✦ getYulduz xaritasida` : `${d ? d.name : ''} yulduzi ✦ getYulduz xaritasida`;
  $('cardImg').src = cardUrl; $('cardImg').hidden = false; $('cardNote').hidden = true;
  $('cardSave').href = cardUrl; $('cardSave').hidden = false;
  $('cardTg').href = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`; $('cardTg').hidden = false;
  $('cardShare').hidden = !(navigator.canShare && navigator.canShare({ files: [cardFile] }));
  $('cardShare').dataset.text = text + '\n' + link;
}
$('cardShare').addEventListener('click', async () => {
  try { await navigator.share({ files: [cardFile], text: $('cardShare').dataset.text }); } catch {}
});

/* ---------- tabs: map / rating ---------- */
let tab = 'map';
function showTab(name, { push = true } = {}) {
  tab = name;
  $('mapView').hidden = name !== 'map';
  $('ratingView').hidden = name !== 'rating';
  closeSheet(); hideTip(); markNav();
  if (name === 'rating') { loadRating(); if (push) ratingHash(); window.scrollTo(0, 0); }
  else if (push) history.replaceState(null, '', view.district ? '#t/' + view.district : view.region ? '#v/' + view.region : location.pathname);
  if (name === 'map') requestAnimationFrame(sizeMarks);
}
for (const a of document.querySelectorAll('[data-tab]')) a.addEventListener('click', (e) => { e.preventDefault(); showTab(a.dataset.tab); });

/* ---------- rating ---------- */
const MODES = ['people', 'districts', 'centres', 'week'];
const rate = { mode: 'people', kind: 'IELTS', region: '', district: '', centre: null, sort: 'stars' };
const KIND_NOTE = { IELTS: 'Umumiy ball (0–9)', CEFR: 'Daraja va ball', TOEIC: 'Ball (10–990)', TOPIK: 'Daraja (1–6)' };
const AVG_NOTE = { IELTS: 'oʻrtacha ball', CEFR: 'oʻrtacha ball', TOEIC: 'oʻrtacha ball', TOPIK: 'oʻrtacha daraja' };
// #reyting/<mode>/<kind>/<region>/<district>   (older links: #reyting/<kind>/<region>/<district>)
function ratingHash() {
  const parts = [rate.mode, rate.kind, rate.region, rate.mode === 'people' ? rate.district : ''];
  history.replaceState(null, '', '#reyting/' + parts.join('/').replace(/\/+$/, ''));
}
function openRatingFromHash(h) {
  const seg = h.split('/').slice(1);
  if (MODES.includes(seg[0])) rate.mode = seg.shift();
  const [kind, region, district] = seg;
  if (['IELTS', 'CEFR', 'TOEIC', 'TOPIK'].includes(kind)) rate.kind = kind;
  if (DISTRICT.has(district)) { rate.district = district; rate.region = DISTRICT.get(district).r; }
  else if (REGION.has(region)) rate.region = region;
  showTab('rating');
}
function fillRegions() {
  $('rRegion').innerHTML = '<option value="">Butun Oʻzbekiston</option>' +
    [...AREAS.regions].sort((a, b) => a.name.localeCompare(b.name)).map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
}
function fillDistricts() {
  const ds = AREAS.districts.filter((d) => d.r === rate.region).sort((a, b) => a.name.localeCompare(b.name));
  $('rDistrict').innerHTML = `<option value="">${rate.region ? 'Barcha tuman va shaharlar' : 'Avval viloyatni tanlang'}</option>` +
    ds.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('');
  $('rDistrict').disabled = !rate.region;
}
function drawFilters() {
  for (const b of $('rModes').children) b.setAttribute('aria-selected', b.dataset.m === rate.mode);
  for (const b of $('rKinds').children) b.setAttribute('aria-checked', b.dataset.k === rate.kind);
  for (const b of $('rSort').querySelectorAll('[data-s]')) b.setAttribute('aria-checked', b.dataset.s === rate.sort);
  if (!$('rRegion').options.length) fillRegions();
  $('rRegion').value = rate.region; fillDistricts(); $('rDistrict').value = rate.district;
  const people = rate.mode === 'people';
  $('rDistrictBox').hidden = !people;
  $('rSort').hidden = !(rate.mode === 'districts' || rate.mode === 'centres');
  $('rRegion').closest('label').hidden = rate.mode === 'week';
  $('rCentre').hidden = !(people && rate.centre);
  if (people && rate.centre) $('rCentre').innerHTML = `<span>🏫 ${esc(rate.centre.name)} oʻquvchilari</span><button type="button" aria-label="Filtrni olib tashlash">×</button>`;
}
$('rModes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-m]'); if (!b) return;
  rate.mode = b.dataset.m; if (rate.mode !== 'people') { rate.district = ''; rate.centre = null; }
  ratingHash(); loadRating();
});
$('rKinds').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (!b) return; rate.kind = b.dataset.k; ratingHash(); loadRating(); });
$('rRegion').addEventListener('change', () => { rate.region = $('rRegion').value; rate.district = ''; ratingHash(); loadRating(); });
$('rDistrict').addEventListener('change', () => { rate.district = $('rDistrict').value; ratingHash(); loadRating(); });
$('rSort').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (!b) return; rate.sort = b.dataset.s; loadRating(); });
$('rCentre').addEventListener('click', (e) => { if (e.target.closest('button')) { rate.centre = null; loadRating(); } });

function scoreHTML(kind, r) {
  if (kind === 'IELTS') {
    const parts = [['L', r.l], ['R', r.r], ['W', r.w], ['S', r.s]].filter(([, v]) => v != null).map(([k, v]) => `${k} ${band(kind, v)}`);
    return `<b>${band(kind, r.overall)}</b>${parts.length ? `<small>${parts.join(' · ')}</small>` : ''}`;
  }
  if (kind === 'CEFR') return `<b>${esc(r.level || '—')}</b>${r.overall != null ? `<small>${r.overall} ball</small>` : ''}`;
  if (kind === 'TOPIK') return `<b>${r.level ? esc(r.level) + '-daraja' : '—'}</b>${r.overall != null ? `<small>${r.overall} ball</small>` : ''}`;
  return `<b>${r.overall ?? '—'}</b><small>/ 990</small>`;
}
const avgText = (kind, v) => (v == null ? '—' : kind === 'IELTS' ? Number(v).toFixed(1) : String(v));
let ratingReq = 0, ratingT;
function ratingSoon() { if (tab !== 'rating') return; clearTimeout(ratingT); ratingT = setTimeout(() => loadRating(true), 700); }

async function loadRating(live) {
  drawFilters();
  const q = new URLSearchParams({ kind: rate.kind });
  if (rate.mode === 'people' && rate.district) q.set('district', rate.district); else if (rate.region && rate.mode !== 'week') q.set('region', rate.region);
  if (rate.mode === 'people' && rate.centre) q.set('centre', rate.centre.id);
  if (rate.mode === 'districts' || rate.mode === 'centres') q.set('sort', rate.sort);
  const path = { people: '/api/rating', districts: '/api/rating/districts', centres: '/api/rating/centres', week: '/api/rating/week' }[rate.mode];
  const n = ++ratingReq;
  if (!live) $('board').classList.add('loading');
  let data;
  try { data = await api(path + '?' + q); } catch { $('rMeta').textContent = 'Reytingni yuklab boʻlmadi.'; $('board').classList.remove('loading'); return; }
  if (n !== ratingReq) return;
  $('board').classList.remove('loading');
  const scope = rate.region ? REGION.get(rate.region).name : 'Oʻzbekiston';
  const sampleNote = data.sample ? '<em class="sample">Hozircha haqiqiy natijalar yoʻq — quyida namuna maʼlumotlar.</em>' : '';
  const old = new Map([...$('board').children].map((li) => [li.dataset.id, li.dataset.rank]));
  const moved = (id, rank) => (live && old.size && old.get(id) !== String(rank) ? ' moved' : '');
  $('rDuel').hidden = true;
  $('rAdmin').hidden = !(admin && rate.mode === 'centres');
  if (admin && rate.mode === 'centres') loadCentreAdmin();

  if (rate.mode === 'people' || rate.mode === 'week') {
    const sinceIso = new Date(data.since + 5 * 3600_000).toISOString().slice(0, 10); // Tashkent date
    const where = rate.mode === 'week' ? `Shu hafta · ${uzDate(sinceIso).replace(/ \d{4}$/, '')}dan beri`
      : rate.district ? DISTRICT.get(rate.district).name : scope;
    $('rMeta').innerHTML = `<b>${esc(where)}</b> · ${data.total} ta ishtirokchi · <span>${KIND_NOTE[rate.kind]}</span>` +
      (rate.mode === 'week' ? '<em class="sample muted">Har dushanba eng yaxshilari @getyulduz kanalida eʼlon qilinadi.</em>' : sampleNote);
    $('board').innerHTML = data.rows.length ? data.rows.map((r) => {
      const d = DISTRICT.get(r.district), mine = me && me.id === r.id;
      return `<li data-id="${esc(r.id)}" data-rank="${r.rank}" class="${r.rank <= 3 ? 'top' + r.rank : ''}${mine ? ' me' : ''}${moved(r.id, r.rank)}">
        <button type="button" data-person="${esc(r.id)}">
          <span class="rk">${r.rank}</span>
          <span class="who"><b>${esc(r.name)}${mine ? ' <i>Siz</i>' : ''}</b><small>${esc(d ? d.name : '')}${d && !rate.region ? ', ' + esc(REGION.get(d.r).name) : ''}${r.nickname ? ' · @' + esc(r.nickname) : ''}</small></span>
          <span class="sc">${scoreHTML(rate.kind, r)}</span>
        </button></li>`;
    }).join('') : `<li class="none"><p>${rate.mode === 'week' ? `Bu hafta hali yangi ${esc(rate.kind)} natijasi yoʻq.` : `Bu yerda hali ${esc(rate.kind)} natijasi yoʻq.`}</p><button class="btn gold" type="button" data-me-add>✦ Birinchi boʻling</button></li>`;
  } else {
    const isD = rate.mode === 'districts';
    const label = (r) => (isD ? DISTRICT.get(r.district)?.name || '' : r.name);
    const sub = (r) => (isD ? (rate.region ? '' : REGION.get(r.region)?.name || '') : REGION.get(r.region)?.name || '');
    $('rMeta').innerHTML = `<b>${esc(scope)}</b> · ${data.total} ta ${isD ? 'tuman va shahar' : 'markaz'} · <span>${esc(rate.kind)} egalari soni va ${AVG_NOTE[rate.kind]}</span>` + (isD ? sampleNote : '') +
      (!isD && !data.total ? '<em class="sample muted">Markazlar profillarda “Qayerda tayyorlangansiz?” orqali qoʻshiladi.</em>' : '');
    if (data.rows.length >= 2 && rate.sort === 'stars') {
      const [a, b] = data.rows;
      $('rDuel').hidden = false;
      $('rDuel').innerHTML = `<div class="vs"><span><b>${esc(label(a))}</b><em>${a.stars} ✦</em></span><i>vs</i><span><b>${esc(label(b))}</b><em>${b.stars} ✦</em></span></div>
        <p>${isD ? 'Doʻstlaringni chaqir — tumaningni yuqoriga olib chiq!' : 'Oʻquvchilaringizni chaqiring — markazingizni yuqoriga olib chiqing!'}</p>`;
    }
    $('board').innerHTML = data.rows.length ? data.rows.map((r) => {
      const id = isD ? r.district : r.id;
      const mineHere = isD && me && people.get(me.id)?.district === r.district;
      return `<li data-id="${esc(id)}" data-rank="${r.rank}" class="grp ${r.rank <= 3 ? 'top' + r.rank : ''}${mineHere ? ' me' : ''}${moved(id, r.rank)}">
        <button type="button" ${isD ? `data-gd="${esc(r.district)}"` : `data-gc="${esc(r.id)}" data-gcn="${esc(r.name)}"`}>
          <span class="rk">${r.rank}</span>
          <span class="who"><b>${esc(label(r))}${mineHere ? ' <i>Siz</i>' : ''}</b><small>${esc(sub(r))}</small></span>
          <span class="sc"><b>${r.stars} ✦</b><small>${esc(AVG_NOTE[rate.kind])}: ${avgText(rate.kind, r.avg)}</small></span>
        </button></li>`;
    }).join('') : `<li class="none"><p>${isD ? `Hali ${esc(rate.kind)} natijalari yoʻq.` : 'Hali tasdiqlangan markazlar yoʻq.'}</p><button class="btn gold" type="button" data-me-add>✦ Birinchi boʻling</button></li>`;
  }
  if (live) { $('rLive').classList.remove('blink'); void $('rLive').offsetWidth; $('rLive').classList.add('blink'); }
}
$('board').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.person) openProfile(b.dataset.person);
  else if (b.dataset.gd) { const d = DISTRICT.get(b.dataset.gd); Object.assign(rate, { mode: 'people', region: d.r, district: d.id, centre: null }); ratingHash(); loadRating(); scrollTo(0, 0); }
  else if (b.dataset.gc) { Object.assign(rate, { mode: 'people', region: '', district: '', centre: { id: b.dataset.gc, name: b.dataset.gcn } }); ratingHash(); loadRating(); scrollTo(0, 0); }
  else if (b.hasAttribute('data-me-add')) me ? openProfile(me.id) : openAdd({ district: rate.district || undefined });
});

/* admin: review learning centres typed by users */
let adminCentres = [];
async function loadCentreAdmin() {
  try { adminCentres = (await api('/api/admin/centres')).centres; } catch { $('rAdmin').hidden = true; return; }
  const pending = adminCentres.filter((c) => c.status === 'pending');
  const approved = adminCentres.filter((c) => c.status === 'approved');
  const opts = (c) => approved.filter((a) => a.id !== c.id).sort((a, b) => (a.region === c.region ? -1 : 0) - (b.region === c.region ? -1 : 0) || a.name.localeCompare(b.name))
    .map((a) => `<option value="${esc(a.id)}">${esc(a.name)} · ${esc(REGION.get(a.region)?.name || '')}</option>`).join('');
  $('rAdmin').innerHTML = `<h3>Moderator: markazlar <small>${pending.length} ta kutmoqda · ${approved.length} ta tasdiqlangan</small></h3>` +
    (pending.length ? pending.map((c) => `<div class="arow" data-id="${esc(c.id)}">
      <div><b>${esc(c.name)}</b><small>${esc(REGION.get(c.region)?.name || '')} · ${c.students} ta oʻquvchi</small></div>
      <div class="abtns">
        <button class="btn small" type="button" data-a="approve">Tasdiqlash</button>
        <button class="btn small" type="button" data-a="rename">Nomi</button>
        <button class="btn small" type="button" data-a="region">Viloyat</button>
        ${approved.length ? `<select data-into aria-label="Qaysi markazga qoʻshish"><option value="">Birlashtirish…</option>${opts(c)}</select>` : ''}
        <button class="btn small danger" type="button" data-a="delete">Oʻchirish</button>
      </div></div>`).join('') : '<p class="muted">Kutayotgan markaz yoʻq.</p>') +
    (approved.length ? `<details><summary>Tasdiqlanganlar (${approved.length})</summary>${approved.map((c) => `<div class="arow" data-id="${esc(c.id)}"><div><b>${esc(c.name)}</b><small>${esc(REGION.get(c.region)?.name || '')} · ${c.students} ta</small></div>
      <div class="abtns"><button class="btn small" type="button" data-a="rename">Nomi</button><select data-into aria-label="Birlashtirish"><option value="">Birlashtirish…</option>${opts(c)}</select><button class="btn small danger" type="button" data-a="delete">Oʻchirish</button></div></div>`).join('')}</details>` : '');
}
async function centreAction(id, body) {
  try { await api('/api/admin/centres/' + id, { method: 'POST', json: body }); toast('Saqlandi.'); loadRating(); }
  catch (e) { toast(e.code === 'centre_exists' ? 'Bunday markaz bor — “Birlashtirish”dan foydalaning.' : errText(e)); }
}
$('rAdmin').addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const id = b.closest('[data-id]').dataset.id, c = adminCentres.find((x) => x.id === id);
  if (b.dataset.a === 'rename') { const name = prompt('Markaz nomi:', c.name); if (name && name.trim() !== c.name) centreAction(id, { action: 'rename', name }); }
  else if (b.dataset.a === 'region') {
    const list = AREAS.regions.map((r, i) => `${i + 1}. ${r.name}`).join('\n');
    const k = prompt(`Viloyat raqami:\n${list}`, String(AREAS.regions.findIndex((r) => r.id === c.region) + 1));
    const r = AREAS.regions[Number(k) - 1]; if (r && r.id !== c.region) centreAction(id, { action: 'region', region: r.id });
  } else if (b.dataset.a === 'delete') { if (confirm(`“${c.name}” oʻchirilsinmi? Oʻquvchilar profili qoladi, faqat markazsiz.`)) centreAction(id, { action: 'delete' }); }
  else centreAction(id, { action: b.dataset.a });
});
$('rAdmin').addEventListener('change', (e) => {
  const s = e.target.closest('[data-into]'); if (!s || !s.value) return;
  const id = s.closest('[data-id]').dataset.id, c = adminCentres.find((x) => x.id === id), into = adminCentres.find((x) => x.id === s.value);
  if (confirm(`“${c.name}” → “${into.name}” ga qoʻshilsinmi? (${c.students} ta oʻquvchi koʻchadi)`)) centreAction(id, { action: 'merge', into: into.id }); else s.value = '';
});

/* ---------- admin ---------- */
function setAdmin(t) { admin = t; t ? sessionStorage.setItem('yulduz:admin', t) : sessionStorage.removeItem('yulduz:admin'); }
$('adminForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  setAdmin($('adminToken').value.trim());
  const r = await api('/api/admin/check').catch(() => ({}));
  if (!r.admin) { setAdmin(''); $('adminErr').textContent = 'Token notoʻgʻri.'; return; }
  $('adminModal').hidden = true; toast('Moderator rejimi yoqildi.');
});

function routeHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  const m = h.match(/^edit=([\w-]+)\.([\w-]+)$/);
  if (m) { me = { id: m[1], token: m[2] }; store.set('me', me); updateMe(); history.replaceState(null, '', location.pathname); openAdd({ edit: m[1] }); }
  else if (h === 'add') { history.replaceState(null, '', location.pathname); openAdd(); }
  else if (h === 'admin') { history.replaceState(null, '', location.pathname); $('adminModal').hidden = false; }
  else if (h === 'reyting' || h.startsWith('reyting/')) openRatingFromHash(h);
  else if (h.startsWith('p/') && /^[\w-]{6,40}$/.test(h.slice(2))) openProfile(h.slice(2));
  else if (h.startsWith('t/') && DISTRICT.has(h.slice(2))) go({ level: 'district', region: DISTRICT.get(h.slice(2)).r, district: h.slice(2) }, { push: false });
  else if (h.startsWith('v/') && REGION.has(h.slice(2))) go({ level: 'region', region: h.slice(2) }, { push: false });
}
addEventListener('hashchange', () => { if (AREAS) routeHash(); });

/* ---------- start ---------- */
async function start() {
  AREAS = await (await fetch('/data/areas.json')).json();
  for (const r of AREAS.regions) REGION.set(r.id, r);
  for (const d of AREAS.districts) { DISTRICT.set(d.id, d); RINGS.set(d.id, parseRings(d.path)); }
  setVB([0, 0, AREAS.w, AREAS.h]);
  drawBase(); drawLabels(); crumbs();
  try {
    const { profiles } = await api('/api/profiles');
    for (const p of profiles) people.set(p.id, p);
  } catch { toast('Maʼlumotlarni yuklab boʻlmadi.'); }
  drawStars(); liveStats();
  updateMe();
  connect();

  routeHash();

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
start();
