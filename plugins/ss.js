// plugins/ss.js — Website screenshot 2027
const { cmd } = require('../usmano');
const axios = require('axios');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function normalizeUrl(q) {
    let u = String(q || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    try { new URL(u); return u; } catch (_) { return ''; }
}

async function tryScreenshot(target) {
    const enc = encodeURIComponent(target);
    const attempts = [
        // thum.io (simple, no key)
        async () => {
            const url = `https://image.thum.io/get/width/1280/crop/720/noanimate/${target}`;
            const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 45000, headers: { 'User-Agent': UA }, maxRedirects: 5 });
            if (r.data && r.data.byteLength > 2000) return Buffer.from(r.data);
            throw new Error('thum empty');
        },
        // microlink
        async () => {
            const r = await axios.get(`https://api.microlink.io/?url=${enc}&screenshot=true&meta=false&embed=screenshot.url`, {
                timeout: 45000, headers: { 'User-Agent': UA }
            });
            const shot = r.data?.data?.screenshot?.url;
            if (!shot) throw new Error('microlink no shot');
            const img = await axios.get(shot, { responseType: 'arraybuffer', timeout: 30000, headers: { 'User-Agent': UA } });
            return Buffer.from(img.data);
        },
        // movanest (if alive)
        async () => {
            const r = await axios.get(`https://movanest.xyz/v2/ssweb?url=${enc}&width=1280&height=720&full_page=false`, {
                timeout: 60000, headers: { 'User-Agent': UA }
            });
            const shot = r.data?.screenshot || r.data?.url || r.data?.result;
            if (!shot) throw new Error('movanest fail');
            if (typeof shot === 'string' && shot.startsWith('http')) {
                const img = await axios.get(shot, { responseType: 'arraybuffer', timeout: 30000 });
                return Buffer.from(img.data);
            }
            if (typeof shot === 'string' && shot.startsWith('data:')) {
                const b64 = shot.split(',')[1];
                return Buffer.from(b64, 'base64');
            }
            throw new Error('movanest bad format');
        }
    ];

    const errors = [];
    for (const fn of attempts) {
        try {
            const buf = await fn();
            if (buf && buf.length > 1500) return buf;
        } catch (e) {
            errors.push(e.message);
        }
    }
    throw new Error(errors.join(' | ') || 'all screenshot APIs failed');
}

cmd({
    pattern: 'screenshot',
    alias: ['ss', 'webshot', 'sitepic'],
    react: '🖥️',
    category: 'tools',
    desc: 'Website ka screenshot lo (2027 multi-API)',
    use: '.ss https://google.com',
    filename: __filename
}, async (conn, mek, m, { from, q, reply }) => {
    try {
        const target = normalizeUrl(q);
        if (!target) {
            return reply(
                '*🖥️ WEBSITE SCREENSHOT*\n\n' +
                'Use: `.ss <website URL>`\n' +
                'Example: `.ss https://google.com`'
            );
        }

        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
        const buf = await tryScreenshot(target);
        await conn.sendMessage(from, {
            image: buf,
            caption: `🖥️ Screenshot\n🔗 ${target}`
        }, { quoted: mek });
        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
    } catch (err) {
        console.error('SCREENSHOT ERROR:', err.message);
        reply('❌ Screenshot nahi bana. URL check karo ya baad mein try karo.\n_' + (err.message || '') + '_');
    }
});
