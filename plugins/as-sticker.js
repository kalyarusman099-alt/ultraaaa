// plugins/as-sticker.js
// 2027 popular sticker commands:
//   .as   / .vstick  — video → animated sticker (trending style)
//   .cs   / .cstick  — circle sticker (image/video)
//   .rs   / .rstick  — rounded / soft-edge sticker
// Reply to a short video or image.

const { cmd } = require('../usmano');
const config = require('../config');
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
const ffmpeg = require('fluent-ffmpeg');

ffmpeg.setFfmpegPath(ffmpegPath);

const MAX_VIDEO_SEC = 8; // animated sticker sweet-spot

function unwrap(msg) {
    let m = msg || {};
    for (let i = 0; i < 5; i++) {
        const inner =
            m.ephemeralMessage?.message ||
            m.documentWithCaptionMessage?.message ||
            m.viewOnceMessageV2?.message ||
            m.viewOnceMessage?.message;
        if (!inner) break;
        m = inner;
    }
    return m;
}

function pickMedia(mek) {
    const own = unwrap(mek.message);
    const ctxInfo =
        own.extendedTextMessage?.contextInfo ||
        own.imageMessage?.contextInfo ||
        own.videoMessage?.contextInfo ||
        own.stickerMessage?.contextInfo;
    const quoted = unwrap(ctxInfo?.quotedMessage);
    for (const holder of [own, quoted]) {
        if (!holder) continue;
        if (holder.imageMessage) return { kind: 'image', node: holder.imageMessage };
        if (holder.videoMessage) return { kind: 'video', node: holder.videoMessage };
        if (holder.stickerMessage) return { kind: 'sticker', node: holder.stickerMessage };
    }
    return null;
}

async function download(node, kind) {
    const stream = await downloadContentFromMessage(node, kind);
    const chunks = [];
    for await (const c of stream) chunks.push(c);
    return Buffer.concat(chunks);
}

function tmpFile(ext) {
    return path.join(os.tmpdir(), `usman_as_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`);
}

/** Video → short optimized mp4/webm buffer for sticker (trim + scale) */
function processVideo(inputBuf, { maxSec = MAX_VIDEO_SEC, circle = false } = {}) {
    return new Promise((resolve, reject) => {
        const inFile = tmpFile('mp4');
        const outFile = tmpFile('webm');
        fs.writeFileSync(inFile, inputBuf);

        // Circle: scale + crop to square then circular mask is done later via sharp for static;
        // for video stickers we keep square + high fps animated webp path via wa-sticker-formatter.
        const vf = circle
            ? `scale=512:512:force_original_aspect_ratio=increase,crop=512:512,fps=15`
            : `scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,fps=15`;

        ffmpeg(inFile)
            .setStartTime(0)
            .setDuration(maxSec)
            .outputOptions([
                '-an',              // sticker = no audio track in webp path
                '-vf', vf,
                '-c:v', 'libvpx-vp9',
                '-b:v', '0',
                '-crf', '30',
                '-auto-alt-ref', '0',
                '-pix_fmt', 'yuva420p',
                '-loop', '0',
                '-y'
            ])
            .on('end', () => {
                try {
                    const buf = fs.readFileSync(outFile);
                    cleanup(inFile, outFile);
                    resolve(buf);
                } catch (e) {
                    cleanup(inFile, outFile);
                    reject(e);
                }
            })
            .on('error', (err) => {
                cleanup(inFile, outFile);
                // fallback: just pass original if ffmpeg fails
                reject(err);
            })
            .save(outFile);
    });
}

function cleanup(...files) {
    for (const f of files) try { fs.unlinkSync(f); } catch (_) {}
}

async function makeSticker(buf, { pack, author, type = 'full', quality = 60 }) {
    const { Sticker, StickerTypes } = require('wa-sticker-formatter');
    const sticker = new Sticker(buf, {
        pack: (pack || config.BOT_NAME || 'USMAN-MD').slice(0, 40),
        author: (author || 'USMAN').slice(0, 40),
        type: type === 'crop' || type === 'circle' ? StickerTypes.CROPPED : StickerTypes.FULL,
        quality
    });
    return sticker.toBuffer();
}

async function circlePng(buf) {
    // Make circular static image (for image → circle sticker)
    const size = 512;
    const rounded = Buffer.from(
        `<svg><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/></svg>`
    );
    return sharp(buf)
        .resize(size, size, { fit: 'cover' })
        .composite([{ input: rounded, blend: 'dest-in' }])
        .png()
        .toBuffer();
}

// ═══════════════════════════════════════════
//  .as  — Animated / Video sticker (trending)
// ═══════════════════════════════════════════
cmd({
    pattern: 'as',
    alias: ['vstick', 'vidstick', 'animstick', 'vsticker', 'asticker'],
    desc: 'Video / GIF ko animated sticker banao (2027 trending style)',
    category: 'image',
    react: '✨',
    use: '.as (video pe reply) | .as Pack | Author',
    filename: __filename
}, async (conn, mek, m, ctx) => {
    const { reply, from, q } = ctx;
    const media = pickMedia(mek);
    if (!media || media.kind === 'sticker') {
        return reply('❌ Kisi *video* ya *GIF* pe reply karke `.as` likho.\n\n*Example:*\n`.as`\n`.as USMAN | My Pack`');
    }

    if (media.kind === 'video' && Number(media.node.seconds || 0) > MAX_VIDEO_SEC + 2) {
        return reply(`❌ Video thodi lambi hai. Animated sticker ke liye max *${MAX_VIDEO_SEC}s* best rehta hai.\nPehle trim karke bhejo ya short clip use karo.`);
    }

    const raw = String(q || '').trim();
    const [packIn, authorIn] = raw.split('|').map(s => s.trim());
    const pack = packIn || config.BOT_NAME || 'USMAN-MD';
    const author = authorIn || 'USMAN';

    try {
        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
        let buf = await download(media.node, media.kind);

        if (media.kind === 'video') {
            try {
                // Process for better animated sticker
                buf = await processVideo(buf, { maxSec: MAX_VIDEO_SEC });
            } catch (fe) {
                console.log('[AS] ffmpeg process fail, using raw:', fe.message);
                // wa-sticker-formatter can still try raw video
            }
        } else {
            buf = await sharp(buf).png().toBuffer();
        }

        const out = await makeSticker(buf, { pack, author, type: 'full', quality: media.kind === 'video' ? 45 : 75 });
        await conn.sendMessage(from, { sticker: out }, { quoted: mek });
        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
    } catch (e) {
        console.log('AS ERROR:', e && e.message);
        reply('❌ Animated sticker nahi ban saka.\n_Video short (≤8s) ho, clear ho, aur dobara try karo._\n' + (e.message || ''));
    }
});

// ═══════════════════════════════════════════
//  .cs  — Circle sticker
// ═══════════════════════════════════════════
cmd({
    pattern: 'cs',
    alias: ['cstick', 'circlesticker', 'roundstick'],
    desc: 'Image / short video se circle sticker banao',
    category: 'image',
    react: '🔵',
    use: '.cs (image/video pe reply)',
    filename: __filename
}, async (conn, mek, m, ctx) => {
    const { reply, from, q } = ctx;
    const media = pickMedia(mek);
    if (!media || media.kind === 'sticker') {
        return reply('❌ Image ya short video pe reply karke `.cs` likho.');
    }
    if (media.kind === 'video' && Number(media.node.seconds || 0) > MAX_VIDEO_SEC + 2) {
        return reply(`❌ Video max ${MAX_VIDEO_SEC}s ki honi chahiye circle sticker ke liye.`);
    }

    const raw = String(q || '').trim();
    const [packIn, authorIn] = raw.split('|').map(s => s.trim());
    const pack = packIn || config.BOT_NAME || 'USMAN-MD';
    const author = authorIn || 'USMAN';

    try {
        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
        let buf = await download(media.node, media.kind);

        if (media.kind === 'image') {
            buf = await circlePng(buf);
        } else {
            try {
                buf = await processVideo(buf, { maxSec: MAX_VIDEO_SEC, circle: true });
            } catch (_) {
                // fallback: sharp first frame style not available easily; still try sticker
            }
        }

        const out = await makeSticker(buf, {
            pack,
            author,
            type: 'crop',
            quality: media.kind === 'video' ? 45 : 80
        });
        await conn.sendMessage(from, { sticker: out }, { quoted: mek });
        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
    } catch (e) {
        console.log('CS ERROR:', e && e.message);
        reply('❌ Circle sticker nahi ban saka. Dobara try karo.');
    }
});

// ═══════════════════════════════════════════
//  .rs  — Rounded / soft sticker (image)
// ═══════════════════════════════════════════
cmd({
    pattern: 'rs',
    alias: ['rstick', 'roundcorner', 'softstick'],
    desc: 'Image ko rounded-corner sticker banao',
    category: 'image',
    react: '🟪',
    use: '.rs (image pe reply)',
    filename: __filename
}, async (conn, mek, m, ctx) => {
    const { reply, from, q } = ctx;
    const media = pickMedia(mek);
    if (!media || media.kind !== 'image') {
        return reply('❌ Sirf *image* pe reply karke `.rs` likho.');
    }

    const raw = String(q || '').trim();
    const [packIn, authorIn] = raw.split('|').map(s => s.trim());
    const pack = packIn || config.BOT_NAME || 'USMAN-MD';
    const author = authorIn || 'USMAN';

    try {
        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
        const buf = await download(media.node, 'image');
        const size = 512;
        const r = 64;
        const mask = Buffer.from(
            `<svg width="${size}" height="${size}"><rect x="0" y="0" width="${size}" height="${size}" rx="${r}" ry="${r}" fill="white"/></svg>`
        );
        const rounded = await sharp(buf)
            .resize(size, size, { fit: 'cover' })
            .composite([{ input: mask, blend: 'dest-in' }])
            .png()
            .toBuffer();

        const out = await makeSticker(rounded, { pack, author, type: 'full', quality: 85 });
        await conn.sendMessage(from, { sticker: out }, { quoted: mek });
        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
    } catch (e) {
        console.log('RS ERROR:', e && e.message);
        reply('❌ Rounded sticker nahi ban saka.');
    }
});
