// plugins/fb.js — Facebook downloader 2027 (yt-dlp first)
const { cmd } = require('../usmano');
const axios = require('axios');
const mediaDl = require('../lib/media-dl');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function pickUrl(q, m) {
    const raw = String(q || m?.quoted?.text || '');
    const hit = raw.match(/https?:\/\/(?:www\.|m\.|web\.)?(?:facebook\.com|fb\.watch|fb\.com)\/[^\s]+/i);
    return hit ? hit[0].replace(/[)\]>,.]+$/, '').trim() : String(q || '').trim();
}

async function tryApis(url) {
    const enc = encodeURIComponent(url);
    const list = [
        {
            name: 'movanest',
            get: () => axios.get(`https://movanest.xyz/v2/fbdown?url=${enc}`, { timeout: 20000, headers: { 'User-Agent': UA } }),
            parse: (d) => {
                if (d?.status !== true || !Array.isArray(d.results) || !d.results[0]) return null;
                const r = d.results[0];
                return r.hdQualityLink || r.normalQualityLink || r.url || null;
            }
        }
    ];
    for (const api of list) {
        try {
            const res = await api.get();
            const u = api.parse(res.data);
            if (u) return u;
        } catch (e) {
            console.warn('[FB]', api.name, e.message);
        }
    }
    return null;
}

cmd({
    pattern: 'fb',
    react: '☺️',
    alias: ['facebook', 'fbdl'],
    desc: 'Facebook video download (yt-dlp first)',
    category: 'download',
    use: '.fb <facebook video link>',
    filename: __filename
}, async (conn, mek, m, { from, q, reply }) => {
    let localWhy = '';
    try {
        const url = pickUrl(q, m);
        if (!url || !/facebook\.com|fb\.watch|fb\.com/i.test(url)) {
            return reply('*Facebook video ka link do ☺️*\n\nExample:\n`.fb https://www.facebook.com/...`');
        }

        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});

        // 1) yt-dlp
        try {
            const local = await mediaDl.downloadAnyVideo(url);
            await conn.sendMessage(from, {
                video: local.buffer,
                mimetype: 'video/mp4',
                caption: '*👑 FB VIDEO 👑*\n*👑 BY :❯ USMAN-𝐌𝐃 👑*'
            }, { quoted: mek });
            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return;
        } catch (localErr) {
            localWhy = mediaDl.explainError(localErr);
            console.warn('[FB] yt-dlp failed:', localErr.message);
        }

        // 2) API fallback
        const videoUrl = await tryApis(url);
        if (!videoUrl) {
            return reply('❌ Facebook video nahi mili.' + (localWhy ? '\n\n💡 ' + localWhy : ''));
        }

        await conn.sendMessage(from, {
            video: { url: videoUrl },
            mimetype: 'video/mp4',
            caption: '*👑 FB VIDEO 👑*\n*👑 BY :❯ USMAN-𝐌𝐃 👑*'
        }, { quoted: mek });
        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
    } catch (err) {
        console.log(err);
        reply('❌ Facebook video download nahi ho saki.' + (localWhy ? '\n\n💡 ' + localWhy : ''));
    }
});
