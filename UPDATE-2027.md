# USMAN-MD 2.11.0 — 2027 Ready Update

**Date:** January 2027

## What changed (only what was needed for working commands)

### 1. Baileys upgraded
- `@whiskeysockets/baileys` → **^7.4.0** (latest stable reliability release from Dec 31, 2026)
- 143+ connection / encryption / lost-message fixes
- No public API breakage for this bot’s usage
- Existing sessions still work (no forced re-pair)

### 2. Media / Song downloaders
- **Primary path remains local yt-dlp** (auto-downloads latest binary from GitHub on first use)
- Node.js is passed as JS runtime so YouTube formats keep working
- Public API fallbacks cleaned: removed frequently-dead endpoints (Y2Mate, old Cobalt mirrors, random Vercel/Ryzen)
- Kept: your own `COBALT_API_URL` (recommended) + Loader.to + optional AlyaChan key

### 3. Dependencies refreshed
- `sharp` → ^0.33.5
- `pino` → ^9.6.0
- `mongoose` → ^8.9.0
- Version bumped to **2.11.0**

### What stayed exactly the same
- All branding (`usman.js`), footers, frames, channels, stickers, assets
- Command names, aliases, categories, menu design
- Panel, multi-server logic, pairing, MongoDB session handling
- All 140+ plugins structure and features
- Prefix, owner system, anti-spam, welcome, etc.

## How to deploy this update

```bash
# 1. Replace files with this updated folder
# 2. Install
npm install

# 3. (Optional but recommended) set your own Cobalt for rock-solid YT
#    COBALT_API_URL=https://your-cobalt-instance.example
#    COBALT_API_KEY=...   (if required)

# 4. Start
npm start
```

## Notes for 2027 stability
- Keep `yt-dlp` updated (bot already pulls latest on first media use).
- For age-restricted / region-locked YouTube → put cookies via `YTDLP_COOKIES` or `YTDLP_COOKIES_B64`.
- Baileys 7.4 is actively maintained into 2027.


## Batch 2 — All critical commands (Jan 2027)

### View-once
- `.vv` + `vvcache` hardened for Baileys 7.4 (mediaKey, wrappers, multi-download path)

### Stickers (new)
- `.as` / `.vstick` — video → animated sticker
- `.cs` / `.cstick` — circle sticker  
- `.rs` / `.rstick` — rounded sticker

### Downloaders (yt-dlp first, cleaner fallbacks)
- `lib/media-dl.js` — 2027 YouTube clients (`tv_samsung`, `web_embedded`, …), more retries, modern UA
- `.igdl` / Instagram — rewritten, yt-dlp primary
- `.fb` / Facebook — yt-dlp primary + safer URL pick
- `.tiktok` — yt-dlp **first**, then APIs (was reverse)
- `.song` — dead public APIs removed; Cobalt + Loader kept

### Still using same working engines
- `.video` / `.play` / `.yts` / MediaFire / anime / AI (pollinations) — already local-first or stable free APIs


## Batch 3 — Full command pass

- `.ss` / screenshot — multi-API (thum.io + microlink + movanest), fixed broken URL
- `.apk` — Aptoide search URL corrected (`?query=` format)
- `.video` help text aligned with yt-dlp-first
- Alive version → 2.11.1 (2027)
- All previous batch 1–2 downloaders / VV / stickers retained

