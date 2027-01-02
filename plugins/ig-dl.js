// plugins/ig-dl.js — Instagram downloader (2027)
// Primary: yt-dlp (lib/media-dl) — works for reels/posts without API keys
const axios = require('axios');
const mediaDl = require('../lib/media-dl');
const { cmd } = require('../usmano');
const { fakevCard } = require('../lib/fakevCard');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function pickUrl(q, m) {
    const raw = String(q || m?.quoted?.text || m?.quoted?.body || '');
    const hit = raw.match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s]+/i);
    return hit ? hit[0].replace(/[)\]>,.]+$/, '').trim() : '';
}

async function sendMedia(conn, from, mek, item, caption) {
    if (item.type === 'image' || /\.(jpe?g|png|webp)(\?|$)/i.test(item.url || '')) {
        await conn.sendMessage(from, {
            image: { url: item.url },
            caption
        }, { quoted: mek });
    } else {
        // Prefer buffer when we have it (yt-dlp path)
        if (item.buffer) {
            await conn.sendMessage(from, {
                video: item.buffer,
                mimetype: 'video/mp4',
                caption
            }, { quoted: mek });
        } else {
            await conn.sendMessage(from, {
                video: { url: item.url },
                mimetype: 'video/mp4',
                caption
            }, { quoted: mek });
        }
    }
}

// Public API fallbacks (last resort — change often)
async function tryPublicApis(url) {
    const enc = encodeURIComponent(url);
    const apis = [
        {
            name: 'bk9',
            url: `https://bk9.fun/download/instagram?url=${enc}`,
            parse: (d) => {
                const arr = d?.BK9 || d?.data || d?.result || [];
                const list = Array.isArray(arr) ? arr : (arr?.url ? [arr] : []);
                return list.map(x => ({
                    url: x.url || x.download_url || x.video || x.media,
                    type: /image|jpg|png/i.test(String(x.type || x.url || '')) ? 'image' : 'video'
                })).filter(x => x.url);
            }
        },
        {
            name: 'sparky',
            url: `https://api-aswin-sparky.koyeb.app/api/downloader/igdl?url=${enc}`,
            parse: (d) => {
                const list = d?.data || d?.result || [];
                return (Array.isArray(list) ? list : []).map(x => ({
                    url: x.url || x.download_url,
                    type: x.type || 'video'
                })).filter(x => x.url);
            }
        }
    ];

    for (const api of apis) {
        try {
            const res = await axios.get(api.url, {
                timeout: 20000,
                headers: { 'User-Agent': UA, Accept: 'application/json' }
            });
            const items = api.parse(res.data);
            if (items.length) return items;
        } catch (e) {
            console.warn('[IGDL]', api.name, e.message);
        }
    }
    return null;
}

cmd({
    pattern: 'igdl',
    alias: ['instagram', 'insta', 'ig'],
    react: '⬇️',
    desc: 'Download Instagram videos/reels/photos (2027 yt-dlp first)',
    category: 'downloader',
    use: '.igdl <Instagram URL>',
    filename: __filename
}, async (conn, mek, m, { from, reply, q }) => {
    let localWhy = '';
    try {
        const url = pickUrl(q, m);
        if (!url) return reply('❌ Instagram link do ya reply karo.\nExample: `.igdl https://www.instagram.com/reel/...`');

        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});

        // 1) LOCAL yt-dlp
        try {
            const local = await mediaDl.downloadAnyVideo(url);
            await conn.sendMessage(from, {
                video: local.buffer,
                mimetype: 'video/mp4',
                caption: `*_ɪɴsᴛᴀɢʀᴀᴍ ᴅᴏᴡɴʟᴏᴀᴅᴇʀ_*\n\n> © USMAN-ᴍᴅ`
            }, { quoted: fakevCard });
            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return;
        } catch (localErr) {
            localWhy = mediaDl.explainError(localErr);
            console.warn('[IGDL] yt-dlp failed:', localErr.message);
        }

        // 2) Public APIs
        const items = await tryPublicApis(url);
        if (!items || !items.length) {
            await conn.sendMessage(from, { react: { text: '❌', key: mek.key } }).catch(() => {});
            return reply('❌ Media nahi mili.\nPrivate / age-restricted / expired link ho sakti hai.' + (localWhy ? '\n\n💡 ' + localWhy : ''));
        }

        const caption = `*_ɪɴsᴛᴀɢʀᴀᴍ ᴅᴏᴡɴʟᴏᴀᴅᴇʀ_*\n\n> © USMAN-ᴍᴅ`;
        for (const item of items.slice(0, 5)) {
            try { await sendMedia(conn, from, mek, item, caption); } catch (e) {
                console.warn('[IGDL] send fail', e.message);
            }
        }
        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
    } catch (e) {
        console.log('IGDL ERROR:', e);
        reply('❌ Instagram download fail: ' + (e.message || e));
    }
});
