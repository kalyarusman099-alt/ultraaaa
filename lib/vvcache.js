// lib/vvcache.js — view-once media ko AATE HI download karke temp mein rakhta hai.
// Baileys 7.4 + 2027: mediaKey / wrappers / download paths harden.
// Kyun: view-once par reply karne se WhatsApp media key / url hata deta hai, to .vv baad mein download nahi kar pata.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { downloadContentFromMessage, downloadMediaMessage } = require('@whiskeysockets/baileys');

const DIR = path.join(process.env.VV_CACHE_DIR || os.tmpdir(), 'usman-vv-cache');
const TTL_MS = (parseInt(process.env.VV_CACHE_HOURS, 10) || 8) * 3600 * 1000;
const MAX_ITEMS = parseInt(process.env.VV_CACHE_MAX, 10) || 50;
const MAX_BYTES = (parseInt(process.env.VV_CACHE_MAX_MB, 10) || 50) * 1024 * 1024;

const VO_WRAPPERS = [
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'viewOnceMessage',
    'viewOnceMessageV2ExtensionMessage' // some clients
];
const OTHER_WRAPPERS = ['ephemeralMessage', 'documentWithCaptionMessage', 'editedMessage'];

const store = new Map();
const pending = new Map();
let downloader = null;

try { fs.mkdirSync(DIR, { recursive: true }); } catch (_) {}

const toBuf = (v) => {
    if (!v) return v;
    if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.from(v);
    if (typeof v === 'string') {
        try { return Buffer.from(v, 'base64'); } catch (_) { return v; }
    }
    if (v.type === 'Buffer' && Array.isArray(v.data)) return Buffer.from(v.data);
    if (typeof v === 'object') {
        const vals = Object.values(v);
        if (vals.length && vals.every(n => typeof n === 'number')) return Buffer.from(vals);
    }
    return v;
};

const fixMedia = (media) => {
    if (!media || typeof media !== 'object') return media;
    const out = { ...media };
    for (const k of ['mediaKey', 'fileSha256', 'fileEncSha256', 'mediaKeyTimestamp']) {
        if (out[k] != null) out[k] = toBuf(out[k]);
    }
    // Baileys 7.x kabhi url empty + directPath deta hai
    if (!out.url && out.directPath) {
        const dp = String(out.directPath);
        out.url = dp.startsWith('http') ? dp : ('https://mmg.whatsapp.net' + (dp.startsWith('/') ? dp : '/' + dp));
    }
    return out;
};

function unwrap(message) {
    let msg = message, viewOnce = false;
    for (let i = 0; i < 8 && msg; i++) {
        let inner = null;
        for (const k of VO_WRAPPERS) {
            if (msg[k]?.message) { inner = msg[k].message; viewOnce = true; break; }
            // kuch builds me wrapper ke under directly media hota hai
            if (msg[k] && (msg[k].imageMessage || msg[k].videoMessage || msg[k].audioMessage)) {
                inner = msg[k]; viewOnce = true; break;
            }
        }
        if (!inner) {
            for (const k of OTHER_WRAPPERS) {
                if (msg[k]?.message) { inner = msg[k].message; break; }
            }
        }
        if (!inner) break;
        msg = inner;
    }
    return { msg, viewOnce };
}

function botNum(conn) {
    try {
        const id = conn?.user?.id || '';
        return String(id).split(':')[0].split('@')[0] || 'bot';
    } catch (_) { return 'bot'; }
}

function keyOf(bot, id) {
    return `${bot}|${String(id || '')}`;
}

function drop(key) {
    const e = store.get(key);
    if (e?.file) try { fs.unlinkSync(e.file); } catch (_) {}
    store.delete(key);
}

function cleanup() {
    const now = Date.now();
    for (const [k, e] of store) {
        if (now - (e.ts || 0) > TTL_MS) drop(k);
    }
    while (store.size > MAX_ITEMS) {
        const oldest = [...store.entries()].sort((a, b) => (a[1].ts || 0) - (b[1].ts || 0))[0];
        if (oldest) drop(oldest[0]);
        else break;
    }
}

async function fetchBuffer(conn, mek, type, media) {
    if (typeof downloader === 'function') return downloader(conn, mek, type, media);
    const kind = type.replace('Message', '');
    const fixed = fixMedia(media);
    const why = [];

    // 1) downloadContentFromMessage (preferred)
    try {
        const stream = await downloadContentFromMessage(fixed, kind);
        const chunks = [];
        for await (const c of stream) chunks.push(c);
        const buf = Buffer.concat(chunks);
        if (buf.length) return buf;
        why.push('empty-stream');
    } catch (e) {
        why.push('dcfm:' + (e.message || e));
    }

    // 2) downloadMediaMessage with reupload
    try {
        const fake = {
            key: mek.key || { remoteJid: mek.key?.remoteJid, id: mek.key?.id },
            message: { [type]: fixed }
        };
        const buf = await downloadMediaMessage(fake, 'buffer', {}, {
            logger: { level: 'silent', child: () => ({ level: 'silent', child: () => ({}) }) },
            reuploadRequest: conn.updateMediaMessage ? conn.updateMediaMessage.bind(conn) : undefined
        });
        if (buf && buf.length) return Buffer.from(buf);
        why.push('dmm-empty');
    } catch (e) {
        why.push('dmm:' + (e.message || e));
    }

    throw new Error('VV fetch failed: ' + why.join(' | '));
}

/**
 * Call this with the RAW message object (before any unwrap/mutation).
 */
function capture(conn, mek, rawMessage) {
    try {
        if (!mek?.key?.id || !rawMessage) return;
        const { msg, viewOnce } = unwrap(rawMessage);
        if (!msg) return;

        const type = Object.keys(msg).find(k => /^(image|video|audio)Message$/.test(k));
        if (!type) return;

        const media = msg[type];
        // viewOnce wrapper OR media.viewOnce flag
        if (!(viewOnce || media.viewOnce === true || media.viewOnce === 1)) return;
        if (!media.mediaKey && !media.directPath && !media.url) return;

        const len = Number(
            media.fileLength?.low !== undefined ? media.fileLength.low :
            media.fileLength?.toNumber ? media.fileLength.toNumber() :
            media.fileLength
        ) || 0;
        if (len && len > MAX_BYTES) return;

        const bot = botNum(conn);
        const id = mek.key.id;
        const key = keyOf(bot, id);
        if (store.has(key) || pending.has(key)) return;

        const job = (async () => {
            const buffer = await fetchBuffer(conn, mek, type, media);
            if (!buffer || !buffer.length) throw new Error('empty');
            if (buffer.length > MAX_BYTES) return;
            const safeId = String(id).replace(/[^\w-]/g, '').slice(0, 80);
            const file = path.join(DIR, `${bot}_${safeId}.bin`);
            await fs.promises.mkdir(DIR, { recursive: true });
            await fs.promises.writeFile(file, buffer);
            store.set(key, {
                file,
                kind: type.replace('Message', ''),
                mimetype: media.mimetype || '',
                caption: media.caption || '',
                ptt: !!media.ptt,
                seconds: media.seconds || 0,
                chat: mek.key.remoteJid,
                sender: mek.key.participant || mek.key.remoteJid,
                pushName: mek.pushName || '',
                ts: Date.now()
            });
            cleanup();
            console.log('[VV CACHE] saved', type, id, (buffer.length / 1024).toFixed(1) + 'KB');
        })().catch((e) => {
            console.log('[VV CACHE] fail:', e && e.message);
        }).finally(() => pending.delete(key));

        pending.set(key, job);
    } catch (e) {
        console.log('[VV CACHE] error:', e && e.message);
    }
}

async function get(conn, id) {
    if (!id) return null;
    const key = keyOf(botNum(conn), id);
    if (pending.has(key)) {
        try { await pending.get(key); } catch (_) {}
    }
    const e = store.get(key);
    if (!e) return null;
    try {
        const buffer = await fs.promises.readFile(e.file);
        return { ...e, buffer };
    } catch (_) {
        drop(key);
        return null;
    }
}

function stats() {
    return { items: store.size, pending: pending.size, dir: DIR };
}

function _setDownloader(fn) { downloader = fn; }

setInterval(cleanup, 15 * 60 * 1000).unref();

module.exports = { capture, get, stats, unwrap, fixMedia, toBuf, _setDownloader };
