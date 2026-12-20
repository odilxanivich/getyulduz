// "Install the app" suggestion that fits the visitor's browser.
// Chromium browsers (Chrome, Edge, Brave, Opera, Samsung Internet, Naver Whale, Yandex) get a real "Oʻrnatish" button.
// Safari (iPhone/iPad/Mac), Firefox, and in-app browsers (Instagram, Telegram, Naver app, Kakao…) get short steps.
// Hidden when already installed; "×" hides it for 14 days.
const KEY = 'yulduz:install';
const ua = navigator.userAgent;
const standalone = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen)').matches || navigator.standalone === true;

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

function snoozed() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v.installed || (v.until && v.until > Date.now()); } catch { return false; }
}
function remember(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} }

// Which browser, and how to install there.
function detect() {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const iosVer = (ua.match(/OS (\d+)_(\d+)/) || []).slice(1).map(Number);
  const iosModern = iosVer.length && (iosVer[0] > 16 || (iosVer[0] === 16 && iosVer[1] >= 4)); // any iOS browser can add to Home Screen
  // In-app browsers can't install: send people to a real browser.
  const inApp = [[/NAVER\(inapp|NAVER\//, 'Naver ilovasi', '⋯ yoki ⋮ → “Boshqa brauzerda ochish”'], [/Instagram/, 'Instagram', '⋯ → “Brauzerda ochish”'],
    [/FBAN|FBAV|FB_IAB/, 'Facebook', '⋯ → “Brauzerda ochish”'], [/KAKAOTALK/, 'KakaoTalk', '⋮ → “Boshqa brauzerda ochish”'], [/Line\//, 'LINE', '⋮ → “Brauzerda ochish”'],
    [/Telegram/, 'Telegram', '⋮ → “Brauzerda ochish”']].find(([re]) => re.test(ua));
  if (inApp) return { kind: 'inapp', name: inApp[1], steps: [inApp[2], 'Ochilgan brauzerda “Oʻrnatish”ni bosing'] };
  if (android && /; wv\)/.test(ua)) return { kind: 'inapp', name: 'Ilova ichidagi brauzer', steps: ['⋮ → “Brauzerda ochish” (Chrome)', 'Chrome’da “Oʻrnatish”ni bosing'] };
  if (ios) {
    if (!/Safari\//.test(ua)) return { kind: 'inapp', name: 'Ilova ichidagi brauzer', steps: ['Havolani Safari’da oching', 'Ulashish ⎙ → “Bosh ekranga qoʻshish”'] };
    const name = /CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : /EdgiOS/.test(ua) ? 'Edge' : /OPiOS|OPT\//.test(ua) ? 'Opera' : /Whale/.test(ua) ? 'Whale' : /YaBrowser/.test(ua) ? 'Yandex' : 'Safari';
    if (name !== 'Safari' && !iosModern) return { kind: 'switch', name, steps: ['Havolani nusxalang va Safari’da oching', 'Ulashish ⎙ → “Bosh ekranga qoʻshish”'] };
    return { kind: 'steps', name, steps: [name === 'Safari' ? 'Pastdagi Ulashish ⎙ tugmasini bosing' : 'Manzil qatoridagi Ulashish ⎙ tugmasini bosing', '“Bosh ekranga qoʻshish” (Add to Home Screen) ni tanlang', '“Qoʻshish”ni bosing'] };
  }
  if (/Firefox\//.test(ua)) {
    return android ? { kind: 'steps', name: 'Firefox', steps: ['⋮ menyu → “Oʻrnatish” yoki “Bosh ekranga qoʻshish”'] }
      : { kind: 'switch', name: 'Firefox', steps: ['Havolani nusxalang', 'Chrome, Edge, Brave yoki Safari’da oching va “Oʻrnatish”ni bosing'] }; // also Tor Browser
  }
  if (/Macintosh/.test(ua) && /Version\/\d+.*Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) {
    const v = Number((ua.match(/Version\/(\d+)/) || [])[1]);
    return v >= 17 ? { kind: 'steps', name: 'Safari', steps: ['Menyu: Fayl (File) → “Dockga qoʻshish” (Add to Dock)'] }
      : { kind: 'switch', name: 'Safari', steps: ['Safari’ni 17+ versiyaga yangilang', 'yoki Chrome/Edge’da oching'] };
  }
  // Chromium family: a real prompt usually arrives; these steps are the fallback.
  const name = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Whale\//.test(ua) ? 'Whale'
    : /YaBrowser/.test(ua) ? 'Yandex' : navigator.brave ? 'Brave' : 'Chrome';
  const steps = android
    ? { 'Samsung Internet': ['☰ menyu → “Sahifa qoʻshish” → “Bosh ekran”'], Edge: ['… menyu → “Telefonga qoʻshish”'] }[name] || ['⋮ menyu → “Ilovani oʻrnatish” yoki “Bosh ekranga qoʻshish”']
    : { Edge: ['… menyu → “Ilovalar” → “Ushbu saytni ilova sifatida oʻrnatish”'], Whale: ['⋮ menyu → “Ilova sifatida oʻrnatish”'] }[name]
      || ['Manzil qatoridagi ⊕ “Oʻrnatish” belgisini bosing', 'yoki ⋮ menyu → “Ilovani oʻrnatish”'];
  return { kind: 'chromium', name, steps };
}

let deferred = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; if (box) render(); });
addEventListener('appinstalled', () => { remember({ installed: true }); close(); });

let box = null;
const env = detect();
const css = `
.inst{position:fixed;z-index:40;left:12px;right:12px;bottom:calc(16px + env(safe-area-inset-bottom));max-width:440px;margin:0 auto;background:#0f1218;color:#eef1f6;
  border:1px solid #2a3040;border-radius:16px;padding:14px 14px 14px 16px;box-shadow:0 16px 40px rgb(0 0 0/.5);font:14px/1.45 Inter,system-ui,sans-serif;animation:instUp .25s ease-out}
.inst.above{bottom:calc(88px + env(safe-area-inset-bottom))}
@keyframes instUp{from{opacity:0;transform:translateY(12px)}}
.inst .row{display:grid;grid-template-columns:44px 1fr auto;gap:12px;align-items:center}
.inst img{width:44px;height:44px;border-radius:11px}
.inst b{display:block;font-size:15px}
.inst small{color:#98a1b3}
.inst .x{width:32px;height:32px;border-radius:50%;border:1px solid #2a3040;background:none;color:#98a1b3;font-size:18px;cursor:pointer;line-height:1}
.inst .go{margin-top:12px;width:100%;height:42px;border:0;border-radius:11px;background:#ffd36b;color:#1a1405;font-weight:700;font-size:15px;cursor:pointer}
.inst ol{margin:12px 0 0;padding-left:20px;display:grid;gap:4px}
.inst ol li::marker{color:#ffd36b;font-weight:700}
.inst .copy{margin-top:10px;height:36px;padding:0 12px;border-radius:10px;border:1px solid #2a3040;background:none;color:#eef1f6;cursor:pointer;font-weight:600}`;

function render() {
  const title = env.kind === 'inapp' ? 'Brauzerda oching' : env.kind === 'switch' ? 'Ilova uchun boshqa brauzer' : 'getYulduz ilovasini oʻrnating';
  const sub = env.kind === 'inapp' ? `${env.name} ichida oʻrnatib boʻlmaydi` : env.kind === 'switch' ? `${env.name} bu yerda ilova oʻrnatmaydi` : 'Bosh ekrandan bir bosishda — tez va toʻliq ekran';
  const body = deferred
    ? '<button class="go" type="button" data-go>Oʻrnatish</button>'
    : `<ol>${env.steps.map((s) => `<li>${s}</li>`).join('')}</ol>${env.kind === 'inapp' || env.kind === 'switch' ? '<button class="copy" type="button" data-copy>Havolani nusxalash</button>' : ''}`;
  box.innerHTML = `<div class="row"><img src="/icons/icon-192.png" alt=""><div><b>${title}</b><small>${sub}</small></div>
    <button class="x" type="button" aria-label="Yopish" data-x>×</button></div>${body}`;
}
function close() { if (box) { box.remove(); box = null; } }
function show() {
  if (box || standalone || snoozed()) return;
  // Chromium: wait for the real prompt; show steps only if it never comes (e.g. desktop menus).
  if (env.kind === 'chromium' && !deferred && !show.waited) { show.waited = true; return setTimeout(show, 6000); }
  if (!document.getElementById('instCss')) { const s = document.createElement('style'); s.id = 'instCss'; s.textContent = css; document.head.append(s); }
  box = document.createElement('div');
  box.className = 'inst'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Ilovani oʻrnatish');
  const nav = document.querySelector('.bottom');
  if (nav && getComputedStyle(nav).display !== 'none') box.classList.add('above');
  render();
  box.addEventListener('click', async (e) => {
    if (e.target.closest('[data-x]')) { remember({ until: Date.now() + 14 * 86_400_000 }); close(); }
    else if (e.target.closest('[data-go]') && deferred) {
      deferred.prompt();
      const { outcome } = await deferred.userChoice.catch(() => ({}));
      deferred = null;
      if (outcome === 'accepted') { remember({ installed: true }); close(); } else { remember({ until: Date.now() + 14 * 86_400_000 }); close(); }
    } else if (e.target.closest('[data-copy]')) {
      try { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Nusxalandi ✓'; } catch { e.target.textContent = location.href; }
    }
  });
  document.body.append(box);
}
// Give people a moment with the site first.
setTimeout(show, 8000);
export {};
