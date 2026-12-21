// getYulduz admin panel. Talks only to /api/admin/* with the token kept in sessionStorage.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtN = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
const tashkent = (t) => new Date(Number(t) + 5 * 3600_000);
const fmtDate = (t) => { const d = tashkent(t); return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const fmtTime = (t) => { const d = tashkent(t); return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };

let token = sessionStorage.getItem('yulduz:admin') || '';
let AREAS = null;
const REGION = new Map();

class ApiError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }
async function api(path, { method = 'GET', json, raw } = {}) {
  const headers = { authorization: 'Bearer ' + token };
  if (json !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(path, { method, headers, body: json !== undefined ? JSON.stringify(json) : undefined });
  if (raw) { if (!r.ok) throw new ApiError(r.status, 'http_' + r.status); return r; }
  const data = await r.json().catch(() => ({}));
  if (r.status === 403 && /admin_only/.test(data.error || '')) { logout('Sessiya tugadi — qaytadan kiring.'); throw new ApiError(403, 'admin_only'); }
  if (!r.ok) throw new ApiError(r.status, data.error || data.code || 'http_' + r.status);
  return data;
}
const ERR = {
  slow_down: 'Juda koʻp urinish. Birozdan keyin qayta urinib koʻring.', telegram_off: 'Telegram ulanmagan: Render → Environment → TELEGRAM_BOT_TOKEN.',
  centre_exists: 'Bunday markaz bor — “Birlashtirish”dan foydalaning.', empty: 'Matn boʻsh.', not_found: 'Topilmadi.',
};
const errText = (e) => ERR[e.code] || e.message || 'Xato';
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3200); }

/* ---------- login ---------- */
async function check() {
  if (!token) return false;
  try { return !!(await api('/api/admin/check')).admin; } catch { return false; }
}
$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  token = $('token').value.trim();
  $('loginErr').textContent = '';
  try {
    const ok = (await (await fetch('/api/admin/check', { headers: { authorization: 'Bearer ' + token } })).json()).admin;
    if (!ok) throw new Error('bad');
  } catch { token = ''; $('loginErr').textContent = 'Token notoʻgʻri.'; return; }
  sessionStorage.setItem('yulduz:admin', token);
  $('token').value = '';
  enter();
});
function logout(msg) {
  token = ''; sessionStorage.removeItem('yulduz:admin');
  $('shell').hidden = true; $('drawer').hidden = true; $('login').hidden = false;
  if (msg) $('loginErr').textContent = msg;
}
$('logout').addEventListener('click', () => logout());

async function enter() {
  $('login').hidden = true; $('shell').hidden = false;
  if (!AREAS) {
    AREAS = await (await fetch('/data/areas.json')).json();
    for (const r of AREAS.regions) REGION.set(r.id, r);
  }
  route();
}

/* ---------- routing ---------- */
const PAGES = { overview: ['Umumiy', overview], profiles: ['Profillar', profiles], review: ['Tekshiruv', review], centres: ['Markazlar', centres], channel: ['Kanal', channel], waitlist: ['Navbat', waitlist], demo: ['Namuna maʼlumotlar', demo], settings: ['Sozlamalar', settingsPage] };
let page = 'overview';
function route() {
  const name = (location.hash.match(/^#\/(\w+)/) || [])[1];
  page = PAGES[name] ? name : 'overview';
  for (const a of document.querySelectorAll('.blocks a')) a.toggleAttribute('aria-current', a.dataset.p === page);
  $('title').textContent = PAGES[page][0];
  $('actions').innerHTML = '';
  $('content').innerHTML = '<p class="muted">Yuklanmoqda…</p>';
  PAGES[page][1]().catch((e) => { if (e.code !== 'admin_only') $('content').innerHTML = `<div class="panel"><p class="err">Yuklab boʻlmadi: ${esc(errText(e))}</p></div>`; });
  window.scrollTo(0, 0);
  pendingBadge();
}
addEventListener('hashchange', () => { if (!$('shell').hidden) route(); });
async function pendingBadge() {
  try { const o = await api('/api/admin/overview'); const n = o.counts.centresPending; $('navPending').hidden = !n; $('navPending').textContent = n; } catch {}
}
const regionOptions = (sel, first = 'Barcha viloyatlar') => `<option value="">${first}</option>` +
  [...AREAS.regions].sort((a, b) => a.name.localeCompare(b.name)).map((r) => `<option value="${r.id}"${r.id === sel ? ' selected' : ''}>${esc(r.name)}</option>`).join('');
function actions(html) { $('actions').innerHTML = html; }

/* ---------- Umumiy ---------- */
async function overview() {
  const o = await api('/api/admin/overview');
  const c = o.counts;
  const max = Math.max(1, ...o.days.map((d) => d.n));
  const rmax = Math.max(1, ...o.regions.map((r) => r.n));
  actions('<button class="b ghost" type="button" data-refresh>Yangilash</button>');
  $('content').innerHTML = `
    <div class="kpis">
      <div class="kpi dark"><b>${fmtN(c.real)}</b><span>Haqiqiy yulduzlar</span></div>
      <div class="kpi"><b>${fmtN(c.today)}</b><span>Oxirgi 24 soat</span></div>
      <div class="kpi"><b>${fmtN(c.week)}</b><span>Oxirgi 7 kun</span></div>
      <div class="kpi"><b>${fmtN(o.online)}</b><span>Hozir onlayn</span></div>
      <div class="kpi"><b>${fmtN(c.certificates)}</b><span>Natijalar</span></div>
      <div class="kpi"><b>${fmtN(c.goalOnly)}</b><span>Faqat maqsad (xira)</span></div>
      <div class="kpi"><b>${fmtN(c.files)}</b><span>Yuklangan fayllar</span></div>
      <div class="kpi"><b>${fmtN(c.claps)}</b><span>Tabriklashlar jami</span></div>
      <div class="kpi"><b>${fmtN(c.waitlist)}</b><span>Doʻkon navbati</span></div>
      <div class="kpi"><b>${fmtN(c.centresPending)}</b><span>Markaz kutmoqda</span></div>
      <div class="kpi"><b>${fmtN(c.posts7)}</b><span>Kanal postlari (7 kun)${c.postsFailed7 ? ` · ${c.postsFailed7} xato` : ''}</span></div>
      <div class="kpi"><b>${fmtN(c.demo)}</b><span>Namuna profillar</span></div>
    </div>
    <div class="panel"><h2>Yangi yulduzlar <small>oxirgi 14 kun, Toshkent vaqti</small></h2>
      <div class="bars">${o.days.map((d) => `<div title="${d.day}: ${d.n}"><em>${d.n || ''}</em><i style="height:${Math.max(2, Math.round((d.n / max) * 100))}px"></i><small>${Number(d.day.slice(8))}</small></div>`).join('')}</div>
    </div>
    <div class="grid2">
      <div class="panel"><h2>Viloyatlar <small>haqiqiy yulduzlar</small></h2>
        ${o.regions.length ? `<div class="hbars">${o.regions.map((r) => `<div><span>${esc(r.name)}</span><i style="width:${(r.n / rmax) * 100}%"></i><b>${r.n}</b></div>`).join('')}</div>` : '<p class="muted">Hali haqiqiy yulduz yoʻq.</p>'}
      </div>
      <div class="panel"><h2>Holat</h2>
        <dl class="status">
          <div><dt>Telegram kanal</dt><dd><span class="dot${o.telegram ? ' on' : ''}"></span>${o.telegram ? esc(o.channel) : 'ulanmagan'}</dd></div>
          <div><dt>AI sertifikat oʻqish</dt><dd><span class="dot${o.ai ? ' on' : ''}"></span>${o.ai ? 'yoqilgan' : 'oʻchiq'}</dd></div>
          <div><dt>Maʼlumotlar</dt><dd><span class="dot on"></span>Supabase</dd></div>
          <div><dt>Versiya</dt><dd>${esc(o.version || '—')}</dd></div>
        </dl>
      </div>
    </div>`;
  $('actions').querySelector('[data-refresh]').onclick = route;
}

/* ---------- Profillar ---------- */
const pstate = { q: '', type: 'real', region: '', page: 1 };
async function profiles() {
  actions('');
  $('content').innerHTML = `
    <div class="toolbar">
      <input type="search" id="pq" placeholder="Ism, username yoki ID" value="${esc(pstate.q)}" aria-label="Qidirish">
      <select id="ptype" aria-label="Turi">
        ${[['real', 'Haqiqiy'], ['goal', 'Faqat maqsad'], ['files', 'Fayl bilan'], ['demo', 'Namuna'], ['all', 'Hammasi']].map(([v, l]) => `<option value="${v}"${v === pstate.type ? ' selected' : ''}>${l}</option>`).join('')}
      </select>
      <select id="pregion" aria-label="Viloyat">${regionOptions(pstate.region)}</select>
    </div>
    <div id="ptable"></div>`;
  let t;
  $('pq').addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { pstate.q = $('pq').value.trim(); pstate.page = 1; loadProfiles(); }, 300); });
  $('ptype').addEventListener('change', () => { pstate.type = $('ptype').value; pstate.page = 1; loadProfiles(); });
  $('pregion').addEventListener('change', () => { pstate.region = $('pregion').value; pstate.page = 1; loadProfiles(); });
  await loadProfiles();
}
async function loadProfiles() {
  const q = new URLSearchParams({ type: pstate.type, page: pstate.page });
  if (pstate.q) q.set('q', pstate.q);
  if (pstate.region) q.set('region', pstate.region);
  const d = await api('/api/admin/profiles?' + q);
  actions(`<span class="muted">${fmtN(d.total)} ta</span>`);
  $('ptable').innerHTML = d.rows.length ? `
    <div class="tablewrap"><table>
      <thead><tr><th>Ism</th><th>Joy</th><th>Natijalar</th><th>Markaz</th><th class="num">Fayl</th><th class="num">Tabrik</th><th>Qoʻshilgan</th></tr></thead>
      <tbody>${d.rows.map((r) => `<tr class="click" data-id="${esc(r.id)}" tabindex="0">
        <td><b>${esc(r.name)}</b>${r.demo ? '<span class="tag">namuna</span>' : ''}${r.nickname ? `<span class="sub">@${esc(r.nickname)}</span>` : ''}</td>
        <td>${esc(r.place)}<span class="sub">${esc(REGION.get(r.region)?.name || '')}</span></td>
        <td>${r.certs.length ? r.certs.map(esc).join('<br>') : '<span class="muted">—</span>'}</td>
        <td>${r.centre ? esc(r.centre) : '<span class="muted">—</span>'}</td>
        <td class="num">${r.files || ''}</td><td class="num">${r.claps || ''}</td>
        <td>${fmtDate(r.t)}</td></tr>`).join('')}</tbody>
    </table></div>
    <div class="pager"><span class="muted">${d.page} / ${d.pages}</span>
      <button class="b sm" type="button" data-pg="-1"${d.page <= 1 ? ' disabled' : ''}>← Oldingi</button>
      <button class="b sm" type="button" data-pg="1"${d.page >= d.pages ? ' disabled' : ''}>Keyingi →</button></div>`
    : '<div class="tablewrap"><p class="empty">Hech narsa topilmadi.</p></div>';
  for (const b of $('ptable').querySelectorAll('[data-pg]')) b.onclick = () => { pstate.page += Number(b.dataset.pg); loadProfiles(); };
  for (const tr of $('ptable').querySelectorAll('tr[data-id]')) {
    tr.onclick = () => openProfile(tr.dataset.id);
    tr.onkeydown = (e) => { if (e.key === 'Enter') openProfile(tr.dataset.id); };
  }
}
async function openProfile(id) {
  $('drawer').hidden = false;
  $('drawerTitle').textContent = 'Profil';
  $('drawerBody').innerHTML = '<p class="muted">Yuklanmoqda…</p>';
  let d;
  try { d = await api('/api/admin/profiles/' + encodeURIComponent(id)); } catch (e) { $('drawerBody').innerHTML = `<p class="err">${esc(errText(e))}</p>`; return; }
  const p = d.profile;
  $('drawerTitle').textContent = p.name;
  const score = (c) => [['L', c.listening], ['R', c.reading], ['W', c.writing], ['S', c.speaking]].filter(([, v]) => v != null).map(([k, v]) => `${k} ${v}`).join(' · ');
  $('drawerBody').innerHTML = `
    <dl class="kv">
      <dt>Ism</dt><dd>${esc(p.name)}${p.demo ? '<span class="tag">namuna</span>' : ''}</dd>
      <dt>Username</dt><dd>${p.nickname ? '@' + esc(p.nickname) + (p.platform ? ` <span class="muted">(${esc(p.platform)})</span>` : '') : '—'}</dd>
      <dt>Joy</dt><dd>${esc(p.place)}, ${esc(p.regionName)}${p.show_full ? '' : ' <span class="muted">(faqat viloyat koʻrinadi)</span>'}</dd>
      <dt>Markaz</dt><dd>${p.centre ? `${esc(p.centre.name)} <span class="muted">· ${p.centre.status === 'approved' ? 'tasdiqlangan' : 'kutmoqda'}</span>` : '—'}</dd>
      <dt>Tabriklar</dt><dd>${p.claps}</dd>
      <dt>Qoʻshilgan</dt><dd>${fmtTime(p.created_at)}${Number(p.updated_at) !== Number(p.created_at) ? ` <span class="muted">· oʻzgargan ${fmtTime(p.updated_at)}</span>` : ''}</dd>
      <dt>ID</dt><dd><code>${esc(p.id)}</code></dd>
    </dl>
    <div class="panel"><h2>Natijalar va maqsadlar</h2>
      ${d.certs.length ? `<div class="tablewrap"><table><thead><tr><th>Turi</th><th>Ball</th><th>Sertifikatdagi ism</th><th>Manba</th></tr></thead><tbody>
        ${d.certs.map((c) => `<tr><td>${c.goal ? '<span class="tag">maqsad</span>' : ''} ${esc(c.kind)}${c.test_date ? `<span class="sub">${esc(c.test_date)}</span>` : ''}</td>
          <td><b>${esc(c.text.replace(c.kind + ' ', ''))}</b>${score(c) ? `<span class="sub">${esc(score(c))}</span>` : ''}</td>
          <td>${c.private_name ? esc(c.private_name) : '<span class="muted">—</span>'}</td>
          <td>${c.goal ? '—' : c.source === 'ai' ? 'AI oʻqigan' : 'qoʻlda'}${c.upload_id ? '<span class="sub">fayl bor</span>' : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Natija yoʻq.</p>'}
      <p class="fine" style="margin-top:8px">“Sertifikatdagi ism” faqat shu yerda koʻrinadi — profil ismi bilan solishtiring.</p>
    </div>
    <div class="panel"><h2>Fayllar <small>yopiq, faqat admin</small></h2>
      ${d.uploads.length ? d.uploads.map((u) => `<div class="crow"><div class="who"><b>${esc(u.mime)}</b><small>${Math.round(u.size / 1024)} KB · ${fmtTime(u.t)}${u.read && u.read.kind ? ` · AI: ${esc(u.read.kind)} ${esc(u.read.overall ?? u.read.level ?? '')}` : ''}</small></div>
        <button class="b sm" type="button" data-file="${esc(u.id)}">Ochish</button></div>`).join('') : '<p class="muted">Fayl yuklanmagan.</p>'}
    </div>
    <div class="btnrow">
      <a class="b" href="/#p/${encodeURIComponent(p.id)}" target="_blank" rel="noopener">Saytda ochish</a>
      <button class="b" type="button" data-relink="${esc(p.id)}">Yangi tahrir havolasi</button>
      <button class="b solid" type="button" data-del="${esc(p.id)}">Profilni oʻchirish</button>
    </div>
    <div id="relinkOut" hidden></div>`;
  for (const b of $('drawerBody').querySelectorAll('[data-file]')) b.onclick = async () => {
    try { const r = await api('/api/admin/uploads/' + b.dataset.file, { raw: true }); window.open(URL.createObjectURL(await r.blob()), '_blank', 'noopener'); }
    catch (e) { toast(errText(e)); }
  };
  $('drawerBody').querySelector('[data-relink]').onclick = async () => {
    if (!confirm('Eski tahrir havolasi ishlamay qoladi. Yangi havola yaratilsinmi?')) return;
    try {
      const r = await api('/api/admin/profiles/' + encodeURIComponent(p.id) + '/edit-link', { method: 'POST' });
      const out = $('relinkOut');
      out.hidden = false;
      out.innerHTML = `<div class="panel"><h2>Yangi havola <small>faqat bir marta koʻrsatiladi</small></h2>
        <input id="relinkVal" readonly value="${esc(r.link)}" style="width:100%">
        <div class="btnrow" style="margin-top:10px"><button class="b solid" type="button" id="relinkCopy">Nusxalash</button></div>
        <p class="fine" style="margin-top:10px">Havolani faqat profil egasiga shaxsiy xabarda yuboring. Kanal yoki ommaviy joyga qoʻymang.</p></div>`;
      $('relinkCopy').onclick = async () => { try { await navigator.clipboard.writeText(r.link); toast('Nusxalandi'); } catch { $('relinkVal').select(); toast('Oʻzingiz nusxalang'); } };
      $('relinkVal').select();
    } catch (e) { toast(errText(e)); }
  };
  $('drawerBody').querySelector('[data-del]').onclick = async () => {
    if (!confirm(`“${p.name}” profili va uning fayllari butunlay oʻchirilsinmi? Buni qaytarib boʻlmaydi.`)) return;
    try { await api('/api/profiles/' + encodeURIComponent(p.id), { method: 'DELETE' }); toast('Oʻchirildi.'); closeDrawer(); if (page === 'profiles') loadProfiles(); }
    catch (e) { toast(errText(e)); }
  };
}
function closeDrawer() { $('drawer').hidden = true; }
$('drawerClose').onclick = closeDrawer;
$('drawer').addEventListener('click', (e) => { if (e.target === $('drawer')) closeDrawer(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('drawer').hidden) closeDrawer(); });

/* ---------- Markazlar ---------- */
async function centres() {
  const { centres: list } = await api('/api/admin/centres');
  const pending = list.filter((c) => c.status === 'pending'), approved = list.filter((c) => c.status === 'approved');
  actions(`<span class="muted">${pending.length} kutmoqda · ${approved.length} tasdiqlangan</span>`);
  const merge = (c) => approved.filter((a) => a.id !== c.id)
    .sort((a, b) => (b.region === c.region) - (a.region === c.region) || a.name.localeCompare(b.name))
    .map((a) => `<option value="${a.id}">${esc(a.name)} · ${esc(REGION.get(a.region)?.name || '')}</option>`).join('');
  const row = (c) => `<div class="crow" data-id="${esc(c.id)}">
      <div class="who"><b>${esc(c.name)}</b><small>${esc(REGION.get(c.region)?.name || '')} · ${c.students} ta oʻquvchi · ${fmtDate(c.t)}</small></div>
      <div class="acts">
        ${c.status === 'pending' ? '<button class="b sm solid" type="button" data-a="approve">Tasdiqlash</button>' : ''}
        <button class="b sm" type="button" data-a="rename">Nomini oʻzgartirish</button>
        <select data-region aria-label="Viloyat">${regionOptions(c.region, 'Viloyat…')}</select>
        ${approved.length > (c.status === 'approved' ? 1 : 0) ? `<select data-into aria-label="Birlashtirish"><option value="">Birlashtirish…</option>${merge(c)}</select>` : ''}
        <button class="b sm" type="button" data-a="delete">Oʻchirish</button>
      </div></div>`;
  $('content').innerHTML = `
    <div class="panel"><h2>Kutayotganlar <small>foydalanuvchilar yozgan yangi nomlar</small></h2>
      ${pending.length ? pending.map(row).join('') : '<p class="muted">Kutayotgan markaz yoʻq.</p>'}
      <p class="fine" style="margin-top:10px">Bir xil markaz turlicha yozilgan boʻlsa (“Registan LC” va “Registan academy”), “Birlashtirish” orqali bittasiga qoʻshing — oʻquvchilar koʻchadi. “LC / oʻquv markazi / academy” va katta-kichik harf avtomatik e'tiborga olinmaydi.</p>
    </div>
    <div class="panel"><h2>Tasdiqlanganlar</h2>${approved.length ? approved.map(row).join('') : '<p class="muted">Hali yoʻq.</p>'}</div>`;
  const act = async (id, body) => {
    try { await api('/api/admin/centres/' + id, { method: 'POST', json: body }); toast('Saqlandi.'); centres(); pendingBadge(); }
    catch (e) { toast(errText(e)); }
  };
  for (const r of $('content').querySelectorAll('.crow[data-id]')) {
    const c = list.find((x) => x.id === r.dataset.id);
    r.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'rename') { const name = prompt('Markaz nomi:', c.name); if (name && name.trim() && name.trim() !== c.name) act(c.id, { action: 'rename', name: name.trim() }); }
      else if (b.dataset.a === 'delete') { if (confirm(`“${c.name}” oʻchirilsinmi? Oʻquvchilar profili qoladi, faqat markazsiz.`)) act(c.id, { action: 'delete' }); }
      else act(c.id, { action: b.dataset.a });
    });
    const reg = r.querySelector('[data-region]');
    reg.addEventListener('change', () => { if (reg.value && reg.value !== c.region) act(c.id, { action: 'region', region: reg.value }); else reg.value = c.region; });
    const into = r.querySelector('[data-into]');
    if (into) into.addEventListener('change', () => {
      const t = list.find((x) => x.id === into.value); if (!t) return;
      if (confirm(`“${c.name}” → “${t.name}” ga qoʻshilsinmi? ${c.students} ta oʻquvchi koʻchadi, “${c.name}” oʻchadi.`)) act(c.id, { action: 'merge', into: t.id }); else into.value = '';
    });
  }
}

/* ---------- Kanal ---------- */
async function channel() {
  const d = await api('/api/admin/channel');
  const s = d.settings;
  actions('<button class="b ghost" type="button" data-refresh>Yangilash</button>');
  const hookOn = d.webhook && d.webhook.url && d.webhook.url.endsWith('/api/telegram/hook');
  $('content').innerHTML = `
    ${!d.enabled ? `<div class="panel"><h2>Telegram ulanmagan</h2><ol class="fine" style="margin:0;padding-left:18px;line-height:1.8">
      <li>Telegramda <b>@BotFather</b> → <code>/newbot</code> → tokenni nusxalang.</li>
      <li>Botni <b>${esc(d.channel)}</b> kanaliga admin qilib qoʻshing (“Post messages” yoqilgan).</li>
      <li>Render → Environment → <code>TELEGRAM_BOT_TOKEN</code> = token. Saqlang, sayt qayta ishga tushadi.</li></ol></div>` : ''}
    <div class="grid2">
      <div class="panel"><h2>Yangilik yuborish <small>${esc(d.channel)} kanaliga</small></h2>
        <div class="compose">
          <textarea id="news" maxlength="4000" placeholder="Masalan: Bugun 100-yulduz qoʻshildi!" ${d.enabled ? '' : 'disabled'}></textarea>
          <div class="row"><span class="fine"><span id="newsCount">0</span> / 4000 · havolalar avtomatik ochiladi</span>
            <button class="b solid" type="button" id="send" ${d.enabled ? '' : 'disabled'}>Kanalga yuborish</button></div>
          <div class="preview" id="preview"></div>
        </div>
      </div>
      <div class="panel"><h2>Bot va kanal</h2>
        <dl class="status">
          <div><dt>Bot</dt><dd><span class="dot${d.bot ? ' on' : ''}"></span>${d.bot ? '@' + esc(d.bot.username) : esc(d.botError || 'ulanmagan')}</dd></div>
          <div><dt>Kanal</dt><dd><span class="dot${d.chat ? ' on' : ''}"></span>${d.chat ? `${esc(d.chat.title)}${d.chat.members != null ? ` · ${fmtN(d.chat.members)} obunachi` : ''}` : esc(d.chatError || '—')}</dd></div>
          <div><dt>Botga “news” yozish</dt><dd><span class="dot${hookOn ? ' on' : ''}"></span>${hookOn ? 'yoqilgan' : 'oʻchiq'}${d.webhook && d.webhook.lastError ? `<br><small class="muted">${esc(d.webhook.lastError)}</small>` : ''}</dd></div>
        </dl>
        <div class="btnrow" style="margin-top:12px">
          <button class="b sm${hookOn ? '' : ' solid'}" type="button" id="hook" ${d.enabled ? '' : 'disabled'}>${hookOn ? 'Botni uzish' : 'Botni ulash'}</button>
        </div>
        <p class="fine" style="margin-top:12px">Ulangandan keyin botga <code>news Matn…</code> deb yozing — matn darhol kanalga chiqadi. Faqat quyidagi ID egalariga ruxsat. IDni bilish uchun botga <code>/start</code> yozing.</p>
        <label class="fine" for="tgAdmins" style="display:block;margin:12px 0 6px;color:var(--ink);font-weight:600">Ruxsat berilgan Telegram ID lar</label>
        <div class="toolbar"><input id="tgAdmins" value="${esc(s.tgAdmins.join(', '))}" placeholder="123456789, 987654321"><button class="b sm" type="button" id="saveAdmins">Saqlash</button></div>
      </div>
    </div>
    <div class="grid2">
      <div class="panel"><h2>Avtomatik postlar</h2>
        <div class="switches">${Object.entries({ star: 'Yangi yulduz (natija bilan)', goal: 'Yangi maqsad', lit: 'Yulduz yondi (maqsad → natija)', better: 'Yangi yoki yaxshilangan natija', weekly: 'Hafta yulduzlari (dushanba 09:00)' })
          .map(([k, l]) => `<label class="switch"><span>${esc(l)}</span><input type="checkbox" data-auto="${k}"${s.auto[k] ? ' checked' : ''}></label>`).join('')}</div>
        <p class="fine" style="margin-top:10px">Tabriklashlar, ism/joy oʻzgarishi, oʻchirish va namuna profillar hech qachon post qilinmaydi. Avto-postlar soatiga 80 tagacha.</p>
      </div>
      <div class="panel"><h2>Tarix <small>oxirgi 100 ta</small></h2>
        <div id="posts">${d.posts.length ? d.posts.map((p) => `<div class="post">
          <header><span class="dot${p.ok ? ' on' : ''}"></span><b style="color:var(--ink)">${esc(d.kinds[p.kind] || p.kind)}</b> · ${fmtTime(p.created_at)}${p.ok ? '' : ` · xato: ${esc(p.error)}`}</header>
          <p>${esc(p.text)}</p></div>`).join('') : '<p class="muted">Hali post yoʻq.</p>'}</div>
      </div>
    </div>`;
  $('actions').querySelector('[data-refresh]').onclick = route;
  const ta = $('news');
  const upd = () => { $('newsCount').textContent = ta.value.length; $('preview').textContent = ta.value; };
  ta.addEventListener('input', upd);
  $('send').onclick = async () => {
    const text = ta.value.trim();
    if (text.length < 2) return toast('Matn boʻsh.');
    if (!confirm(`${d.channel} kanaliga yuborilsinmi?\n\n${text.slice(0, 300)}${text.length > 300 ? '…' : ''}`)) return;
    $('send').disabled = true;
    try { const r = await api('/api/admin/channel/send', { method: 'POST', json: { text } }); if (r.ok) { toast('Yuborildi'); ta.value = ''; upd(); channel(); } }
    catch (e) { toast('Yuborilmadi: ' + errText(e)); }
    finally { $('send').disabled = false; }
  };
  $('hook').onclick = async () => {
    try { await api('/api/admin/channel/webhook', { method: 'POST', json: { on: !hookOn } }); toast(hookOn ? 'Bot uzildi.' : 'Bot ulandi.'); channel(); }
    catch (e) { toast(errText(e)); }
  };
  $('saveAdmins').onclick = async () => {
    const ids = $('tgAdmins').value.split(/[\s,;]+/).filter(Boolean);
    const bad = ids.filter((x) => !/^\d{3,15}$/.test(x));
    if (bad.length) return toast('Faqat raqamli ID: ' + bad.join(', '));
    try { await api('/api/admin/settings', { method: 'POST', json: { tgAdmins: ids } }); toast('Saqlandi.'); } catch (e) { toast(errText(e)); }
  };
  for (const cb of $('content').querySelectorAll('[data-auto]')) cb.addEventListener('change', async () => {
    try { await api('/api/admin/settings', { method: 'POST', json: { auto: { [cb.dataset.auto]: cb.checked } } }); toast(cb.checked ? 'Yoqildi.' : 'Oʻchirildi.'); }
    catch (e) { cb.checked = !cb.checked; toast(errText(e)); }
  });
  for (const p of $('posts').querySelectorAll('.post')) p.onclick = () => p.classList.toggle('open');
}

/* ---------- Navbat (merch waitlist) ---------- */
const PRODUCT = { hoodie: 'Hoodie', cap: 'Kepka', case: 'Telefon gʻilofi' };
async function waitlist() {
  const { waitlist: rows } = await api('/api/admin/waitlist');
  const by = {}; for (const r of rows) by[r.product] = (by[r.product] || 0) + 1;
  actions(`<button class="b" type="button" id="csv"${rows.length ? '' : ' disabled'}>CSV yuklab olish</button>`);
  $('content').innerHTML = `
    <div class="kpis">${Object.entries(PRODUCT).map(([k, l]) => `<div class="kpi"><b>${by[k] || 0}</b><span>${l}</span></div>`).join('')}<div class="kpi dark"><b>${rows.length}</b><span>Jami</span></div></div>
    ${rows.length ? `<div class="tablewrap"><table><thead><tr><th>Mahsulot</th><th>Ism</th><th>Aloqa</th><th>Oʻlcham</th><th>Sana</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr data-id="${esc(r.id)}"><td>${esc(PRODUCT[r.product] || r.product)}</td><td>${esc(r.name)}</td>
        <td>${/^@/.test(r.contact) ? `<a href="https://t.me/${esc(r.contact.slice(1))}" target="_blank" rel="noopener">${esc(r.contact)}</a>` : esc(r.contact)}</td>
        <td>${esc(r.size || '—')}</td><td>${fmtDate(r.created_at)}</td><td class="num"><button class="b sm ghost" type="button" data-del>Oʻchirish</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="tablewrap"><p class="empty">Navbat boʻsh.</p></div>'}`;
  if (rows.length) $('csv').onclick = () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['product,name,contact,size,joined', ...rows.map((r) => [r.product, r.name, r.contact, r.size, new Date(Number(r.created_at)).toISOString()].map(q).join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = 'getyulduz-waitlist.csv'; a.click();
  };
  for (const b of $('content').querySelectorAll('[data-del]')) b.onclick = async () => {
    const tr = b.closest('tr'); if (!confirm('Bu yozuv oʻchirilsinmi?')) return;
    try { await api('/api/admin/waitlist/' + tr.dataset.id, { method: 'DELETE' }); waitlist(); } catch (e) { toast(errText(e)); }
  };
}

/* ---------- Namuna ---------- */
async function demo() {
  const o = await api('/api/admin/overview');
  const n = o.counts.demo;
  $('content').innerHTML = `
    <div class="panel"><h2>Namuna maʼlumotlar <small>${n ? `${n} ta namuna profil bor` : 'namuna yoʻq'}</small></h2>
      <p style="margin-top:0">Sayt boʻsh koʻrinmasligi uchun ~140 ta sinov profili. Ular xaritada xira yulduz, “Namuna” belgisi bilan chiqadi, faqat oʻzaro reytinglanadi va kanalga post qilinmaydi.
      Haqiqiy foydalanuvchilar yigʻilgach, oʻchirib tashlang — haqiqiy profillarga tegilmaydi.</p>
      <div class="btnrow">
        <button class="b solid" type="button" id="demoAdd"${n ? ' disabled' : ''}>Namunalarni qoʻshish</button>
        <button class="b" type="button" id="demoRemove"${n ? '' : ' disabled'}>Hammasini oʻchirish</button>
      </div>
      <p class="fine" style="margin-top:10px">Ochiq turgan sahifalar avtomatik yangilanadi.</p>
    </div>`;
  $('demoAdd').onclick = async () => { try { const r = await api('/api/admin/demo', { method: 'POST', json: { action: 'add' } }); toast(`${r.added} ta qoʻshildi.`); demo(); } catch (e) { toast(errText(e)); } };
  $('demoRemove').onclick = async () => {
    if (!confirm(`${n} ta namuna profil oʻchirilsinmi?`)) return;
    try { const r = await api('/api/admin/demo', { method: 'POST', json: { action: 'remove' } }); toast(`${r.removed} ta oʻchirildi.`); demo(); } catch (e) { toast(errText(e)); }
  };
}

/* ---------- Sozlamalar ---------- */
async function settingsPage() {
  const o = await api('/api/admin/overview');
  $('content').innerHTML = `
    <div class="grid2">
      <div class="panel"><h2>Tizim</h2>
        <dl class="status">
          <div><dt>Versiya</dt><dd>${esc(o.version || '—')}</dd></div>
          <div><dt>Maʼlumotlar bazasi</dt><dd><span class="dot on"></span>Supabase Postgres</dd></div>
          <div><dt>Fayllar</dt><dd><span class="dot on"></span>Supabase Storage (yopiq)</dd></div>
          <div><dt>AI sertifikat oʻqish</dt><dd><span class="dot${o.ai ? ' on' : ''}"></span>${o.ai ? 'yoqilgan' : 'oʻchiq — ANTHROPIC_API_KEY'}</dd></div>
          <div><dt>Telegram</dt><dd><span class="dot${o.telegram ? ' on' : ''}"></span>${o.telegram ? esc(o.channel) : 'oʻchiq — TELEGRAM_BOT_TOKEN'}</dd></div>
        </dl>
      </div>
      <div class="panel"><h2>Xavfsizlik</h2>
        <p style="margin-top:0">Admin faqat shu sahifada. Saytning oʻzida hech qanday admin tugmasi yoʻq.</p>
        <ul class="fine" style="padding-left:18px;line-height:1.8;margin:0">
          <li>Token faqat shu brauzer sessiyasida saqlanadi — oyna yopilsa chiqadi.</li>
          <li>Notoʻgʻri token: soatiga 20 urinishdan keyin bloklanadi.</li>
          <li>Hech qachon tokenni havola yoki chatga qoʻymang.</li>
        </ul>
        <div class="btnrow" style="margin-top:14px"><button class="b solid" type="button" id="out2">Chiqish</button></div>
      </div>
    </div>`;
  $('out2').onclick = () => logout();
}

/* ---------- start ---------- */
(async () => {
  if (await check()) enter();
  else { token = ''; sessionStorage.removeItem('yulduz:admin'); $('login').hidden = false; $('token').focus(); }
})();

/* ---------- Tekshiruv: approve or reject uploaded certificates ---------- */
const KIND_LABEL = { IELTS: 'IELTS', CEFR: 'CEFR', TOEIC: 'TOEIC', TOPIK: 'TOPIK', OTHER: 'Boshqa' };
async function review() {
  const r = await api('/api/admin/submissions');
  actions('<button class="b ghost" type="button" data-refresh>Yangilash</button>');
  $('actions').querySelector('[data-refresh]').onclick = route;
  const items = r.items || [];
  $('content').innerHTML = items.length
    ? `<div class="panel"><h2>Kutayotgan sertifikatlar <small>${items.length} ta · faylni ochib tekshiring</small></h2>${items.map(reviewRow).join('')}</div>`
    : '<div class="panel"><p class="muted">Hozircha kutayotgan sertifikat yoʻq.</p></div>';
  for (const b of $('content').querySelectorAll('[data-open]')) b.onclick = () => openUpload(b.dataset.open);
  for (const b of $('content').querySelectorAll('[data-approve]')) b.onclick = () => decide(b.dataset.approve, 'approve');
  for (const b of $('content').querySelectorAll('[data-reject]')) b.onclick = () => decide(b.dataset.reject, 'reject');
}
function reviewRow(s) {
  const f = s.fields || {};
  const vals = { overall: f.overall, l: f.listening, r: f.reading, w: f.writing, s: f.speaking, level: f.level, date: f.test_date };
  const field = (k, label, ph = '') => `<label class="rv"><small>${label}</small><input data-c="${k}" data-orig="${esc(vals[k] ?? '')}" value="${esc(vals[k] ?? '')}" placeholder="${ph}"></label>`;
  return `<div class="crow" data-sub="${esc(s.id)}">
    <div class="who"><b>${esc(s.profile.name)}${s.profile.nickname ? ` <small>@${esc(s.profile.nickname)}</small>` : ''}</b>
      <small>${esc(s.profile.place)}${s.profile.region ? ', ' + esc(s.profile.region) : ''} · ${esc(fmtTime(s.t))}</small>
      <small>Turi: <b>${esc(KIND_LABEL[s.kind] || s.kind)}</b> · Manba: ${esc(s.source || '—')}</small>
      ${f.overall == null && f.listening == null ? '<small class="err">Ballar oʻqilmadi — faylga qarab kiriting</small>' : ''}</div>
    <div class="rvgrid">${field('overall', 'Umumiy / Jami')}${field('l', 'L')}${field('r', 'R')}${field('w', 'W')}${field('s', 'S')}${field('level', 'Daraja')}${field('date', 'Sana', 'YYYY-MM-DD')}</div>
    <div class="acts"><button class="b sm" type="button" data-open="${esc(s.upload)}">Faylni ochish</button>
      <button class="b sm solid" type="button" data-approve="${esc(s.id)}">Tasdiqlash</button>
      <button class="b sm danger" type="button" data-reject="${esc(s.id)}">Rad etish</button></div></div>`;
}
async function openUpload(id) {
  try { const r = await api('/api/admin/uploads/' + encodeURIComponent(id), { raw: true }); window.open(URL.createObjectURL(await r.blob()), '_blank', 'noopener'); }
  catch (e) { toast(errText(e)); }
}
async function decide(id, action) {
  const row = document.querySelector(`[data-sub="${CSS.escape(id)}"]`);
  let body = {};
  if (action === 'approve') {
    body = {}; let edited = false;
    for (const inp of row.querySelectorAll('[data-c]')) { body[inp.dataset.c] = inp.value.trim(); if (inp.value.trim() !== inp.dataset.orig) edited = true; }
    body.edited = edited;
    if (!confirm('Bu sertifikat tasdiqlansinmi? Yulduz yonadi.')) return;
  } else {
    body = { reason: prompt('Rad etish sababi (ixtiyoriy):') || '' };
  }
  try {
    await api(`/api/admin/submissions/${encodeURIComponent(id)}/${action}`, { method: 'POST', json: body });
    toast(action === 'approve' ? 'Tasdiqlandi.' : 'Rad etildi.');
    review();
  } catch (e) { toast(errText(e)); }
}
