# getYulduz — star map of Uzbekistan's certificate holders

A lightweight full-stack PWA. Every person with a language certificate (IELTS, CEFR, TOEIC, TOPIK…) is a glowing star on a dark map of Uzbekistan. Tap a region (viloyat), then a district or city (tuman / shahar), and see who is from there. News go to the Telegram channel **@getyulduz**; contact is **@getyulduzcontact**.

- **Light.** Plain Node.js (22+), no build step, one dependency (`pg`). Runs on **Render**; all data lives in **Supabase**.
- **Live.** New stars and people online arrive instantly over Server-Sent Events.
- **Installable.** PWA manifest + service worker; the map works offline.
- **Uzbek UI.**

## Run it locally (optional)

Uses the same Supabase project as the live site.

```bash
npm install
cp .env.example .env      # fill in DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, ADMIN_TOKEN
npm start                 # http://localhost:3000
```

## What's inside

```
server/
  index.js        HTTP server, static files, routing, security headers
  db.js           Supabase Postgres connection + schema
  files.js        private certificate files in a Supabase Storage bucket
  profiles.js     stars, certificates, rankings, uploads, admin file view
  scan.js         AI reading of certificates (photo or PDF)
  live.js         live updates (SSE)
  lib.js          helpers: body parsing, rate limits, tokens
public/
  index.html, app.css, app.js  the map app
  data/areas.json              14 regions + 199 districts/cities, pre-projected SVG paths
  sw.js, manifest.webmanifest, icons/
tools/build_map.py             rebuilds areas.json from boundary data
```

## How people add themselves

1. **Upload a certificate:** JPG, PNG, WEBP, AVIF or PDF, up to 10 MB. Photos are resized, and AVIF is converted to JPEG in the browser first. With `ANTHROPIC_API_KEY` set, the AI reads the test type, scores (L/R/W/S), level and date. The person checks and corrects them. Without a key, they type the scores.
2. **Name and username:** Instagram, Telegram or other.
3. **Place:** search for a district or city. They can show only the city ("Qoʻqon shahri") or the full line ("Qoʻqon shahri, Fargʻona viloyati, Oʻzbekiston").

There is no login. After saving, the person gets a private **edit link** (`/#edit=…`), and it is also remembered on their device. Anyone with the link can edit or delete the profile.

**Privacy:** certificate files and the name printed on them are never public. Profiles show scores, the test date and a "certificate uploaded" badge. Only an admin can open the files.

**Statistics:** each profile shows its rank per test, in its region and in the whole country (e.g. *Fargʻona viloyati: IELTS 3 / 20*).

## Images (replace with your own)

Put real photos in `public/images/` using exactly these names. Keep the format PNG:

| File | Where it shows | Best size |
|---|---|---|
| `images/hero.png` | About page, top right | 1600 × 1000 (16:10) |
| `images/og.png` | Preview when the link is shared in Telegram, Instagram etc. | 1200 × 630 |
| `images/merch/hoodie.png` | Shop: Hoodie | 1200 × 1500 (4:5) |
| `images/merch/cap.png` | Shop: Kepka | 1200 × 1500 (4:5) |
| `images/merch/case.png` | Shop: Telefon gʻilofi | 1200 × 1500 (4:5) |

`fix.sh` never overwrites your images. Prices, names and texts of products: `public/about.js`, top of the file.

## Sample data

```bash
npm run demo:add      # ~140 sample people
npm run demo:remove   # delete all of them (real users are never touched)
```

Samples carry a "Namuna" tag, show as paler stars, and are ranked only among themselves, so real users' statistics stay honest. Remove them once real people start joining.

## Moderation

Open **/admin** and log in with `ADMIN_TOKEN` (see *Admin panel* below). Sample people can also be added/removed there (Namuna).

## Engagement features

- **Rank card** — after adding yourself (and on any profile: “Ulashish”), a 1080×1920 story image: map with your district lit, `#3 IELTS · Chilonzor tumanida`, region and country rank, badges, `getyulduz.uz`. Shares as a file on phones, or saves / opens Telegram share.
- **Shahar jangi** — Reyting → *Shahar jangi*: districts by number of people with the chosen test, or by average score. Top two shown as a duel.
- **Yangi yulduz moment** — a new star makes its district glow gold on everyone's map, and the live feed says “Qoʻqon shahridan yangi IELTS 7.5”.
- **Badges** — 🥇 *Birinchi yulduz* (first person in the district), 🏆 *Top 10* (top 10 in the region for some test), 💎 *8+ klubi* (IELTS 8.0+). Computed live, so they move when rankings change.
- **Hafta** — Reyting → *Hafta*: new results since Monday 09:00 (Tashkent). Every Monday after 09:00 the top results of the past week are posted to the channel. Render free sleeps, so the post goes out on the first visit after 09:00.
- **Learning centres** — optional “Qayerda tayyorlangansiz?”. People pick from approved centres or type a new one, which waits for you. Names are matched ignoring “LC / learning centre / oʻquv markazi / academy”, case and punctuation, so “Registan LC” and “REGISTAN oʻquv markazi” are one centre; the same name in another region is a separate branch. Review them in **/admin → Markazlar**: approve, rename, change region, merge into another, delete.
- **Goals** — “🎯 Hali topshirmadim — maqsad qoʻyaman”: a target score and exam date. Shown as a dim outlined star; when a real result is added the star lights up and the channel gets “🌟 Yulduz yondi”. Goals never count in rankings.
- **👏** — one per browser per profile, live count, no comments.

### Admin panel — `/admin`

Everything admin lives only at **getyulduz.uz/admin** (the public site has no admin buttons). Log in with `ADMIN_TOKEN`; it is kept only for that browser tab. 20 wrong tokens per hour from one IP are blocked.

| Section | What it does |
|---|---|
| Umumiy | stars, today / 7 days, online now, results, goals, files, 👏, waitlist, pending centres, channel posts, 14-day chart, regions |
| Profillar | search, filter (real / goal-only / with file / sample), open a profile: scores, the name read from the certificate, private files, delete |
| Markazlar | approve, rename, change region, merge duplicates, delete |
| Kanal | send news to @getyulduz, switch each automatic post type on/off, connect the bot, allowed Telegram IDs, history of every post |
| Navbat | merch waitlist, CSV download, delete rows |
| Namuna | add / remove the ~140 sample people |
| Sozlamalar | system status, logout |

### Telegram channel

1. @BotFather → `/newbot` → copy the token → Render → Environment → `TELEGRAM_BOT_TOKEN`.
2. Add the bot to **@getyulduz** as an admin that can post.
3. `/admin` → **Kanal** → **Botni ulash** (connects the bot to this site).
4. Send `/start` to the bot: it replies with your Telegram ID. Put it in **Ruxsat berilgan Telegram ID lar** → Saqlash.
5. Now write to the bot: `news Bugun 100-yulduz qoʻshildi!` → it is posted to the channel and the bot replies ✅.

Automatic posts: new star (with “first in district”), new goal, goal → result, new/better result, weekly top — each can be switched off in the panel. Never posted: 👏, name/place edits, deletions, sample people. At most 80 automatic posts an hour.

### Install as an app

After 8 seconds the site suggests installing it, adapted to the browser: a real **Oʻrnatish** button in Chrome, Edge, Brave, Opera, Samsung Internet, Naver Whale and Yandex; Share → *Add to Home Screen* steps on iPhone/iPad (Safari, Chrome, Edge, Firefox…); *File → Add to Dock* on Mac Safari 17+; “open in browser” steps inside Instagram, Telegram, Naver app, KakaoTalk, Facebook, LINE; “use another browser” on desktop Firefox / Tor Browser. “×” hides it for 14 days; never shown once installed.

## Deploying: Supabase + Render

### 1. Supabase
1. supabase.com → **New project**, region **Frankfurt (eu-central-1)**. Save the database password.
2. Database string: open the project and click **Connect** (top bar, next to the project name). Direct link: `https://supabase.com/dashboard/project/_?showConnect=true&method=session`.
   - In the panel, set **Method** (or the tab) to **Session pooler**. If you see a *Type* dropdown, keep **URI**.
   - Copy it with the **Copy** button (the field is cut off on screen). It looks like `postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-1-<region>.pooler.supabase.com:5432/postgres`.
   - Replace `[YOUR-PASSWORD]` (brackets too) with your password → **`DATABASE_URL`**. Forgot it? *Database → Settings → Reset database password*.
   - Why not "Direct connection": it is IPv6-only and Render can't reach it.
3. **Project Settings → API Keys** → **Secret keys** → copy `sb_secret_…` → **`SUPABASE_SECRET_KEY`**. Project URL `https://<ref>.supabase.co` → **`SUPABASE_URL`**.

### 2. GitHub
Push this folder to a **private** repo (`.env` is git-ignored, so keys never go to GitHub).

### 3. Render
1. render.com → **New → Blueprint** → connect GitHub → pick the repo. It reads `render.yaml`.
2. Fill in `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `ANTHROPIC_API_KEY` → **Apply**.
3. `ADMIN_TOKEN` is generated: copy it from the service's **Environment** tab.
4. Check `https://<name>.onrender.com/api/health` → `{"ok":true,"database":"ok",…}`.
5. Domain: service → **Settings → Custom Domains** → add `getyulduz.uz` and `www.getyulduz.uz`, then add the DNS records Render shows in the aHOST DNS panel. Render issues HTTPS itself.

Every `git push` redeploys. Tables and the private `certificates` bucket are created on first start; row-level security is on, so Supabase's public API can't read them.

Free-tier notes: Render sleeps after 15 min without visits (next visit waits ~1 min). Supabase pauses a project after a week with no activity; press *Restore* in Supabase if that happens.

## Map data

District and region boundaries come from **geoBoundaries** (UZB ADM1/ADM2, CC BY 4.0), via the `AydosJs/uzbekistan-GeoJSON-map` repository. Names were converted to Uzbek Latin. The data is a few years old: for example, Tashkent's newest district (Yangihayot) is missing. To update it, replace the source file and run `python3 tools/build_map.py <source.json> public/data/areas.json` (needs `shapely`).

## Known limits

- Scores are self-reported. The AI reads the uploaded file, but nothing checks that the file is genuine, so admins should spot-check high scores.
- Under IELTS rules, the name "IELTS" belongs to its owners. A public launch should use your own brand name in the logo and domain.
