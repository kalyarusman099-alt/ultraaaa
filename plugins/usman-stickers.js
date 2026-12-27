// plugins/usman-stickers.js — USMAN MD STICKER PACK
//   .usmanstickers          -> saari USMAN MD stickers ek ek karke bhejta hai
//   .usmanlogo              -> green circle "AM" logo sticker
//   .usmanneon              -> neon "USMAN·MD OFFICIAL" sticker
//   .usmaniam               -> "I AM USMAN MD" badge sticker
//   .usmanlion              -> lion-mane emblem sticker
//   .usmanround             -> round green "USMAN MD" brand sticker
//
// Images: assets/stickers/usman-md/*.png  (apni khud ki artwork daalni ho to
// isi folder mein wahi filenames ke saath apni PNG/WEBP daal do, kuch aur
// chhedne ki zaroorat nahi)

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { cmd } = require('../usmano');
const config = require('../config');

const DIR = path.join(__dirname, '..', 'assets', 'stickers', 'usman-md');
const PACK = config.BOT_NAME || 'USMAN MD';
const AUTHOR = 'USMAN MD';

const ITEMS = [
    { pattern: 'usman',  file: 'usman-logo.png',  title: 'USMAN MD — Logo' },
    { pattern: 'usmanneon',  file: 'usman-neon.png',  title: 'usman MD — Neon' },
    { pattern: 'usmaniam',   file: 'usman-iam.png',   title: 'usman MD — I AM' },
    { pattern: 'usmanlion',  file: 'usman-lion.png',  title: 'usman MD — Lion' },
    { pattern: 'usmanround', file: 'usman-round.png', title: 'usman MD — Round' }
];

async function sendSticker(conn, from, mek, filename) {
    const full = path.join(DIR, filename);
    if (!fs.existsSync(full)) throw new Error(`Missing file: assets/stickers/usman-md/${filename}`);
    const png = await sharp(full).png().toBuffer();
    const { Sticker, StickerTypes } = require('wa-sticker-formatter');
    const sticker = new Sticker(png, {
        pack: PACK,
        author: AUTHOR,
        type: StickerTypes.FULL,
        quality: 90
    });
    const buf = await sticker.toBuffer();
    await conn.sendMessage(from, { sticker: buf }, { quoted: mek });
}

for (const it of ITEMS) {
    cmd({
        pattern: it.pattern,
        desc: it.title,
        use: `.${it.pattern}`,
        category: 'toolkits',
        react: '🖼️',
        filename: __filename
    }, async (conn, mek, m, { from, reply }) => {
        try {
            await sendSticker(conn, from, mek, it.file);
        } catch (e) {
            console.log('USMAN-STICKER ERROR:', e && e.message);
            reply(`❌ Sticker nahi bheja ja saka: ${e.message}`);
        }
    });
}

cmd({
    pattern: 'usmanstickers',
    alias: ['usmanstickerpack', 'usmanmdstickers'],
    desc: 'USMAN MD ki saari stickers ek ek karke bhejo',
    use: '.usmanstickers',
    category: 'toolkits',
    react: '🖼️',
    filename: __filename
}, async (conn, mek, m, { from, reply }) => {
    let sent = 0;
    for (const it of ITEMS) {
        try {
            await sendSticker(conn, from, mek, it.file);
            sent++;
        } catch (e) {
            console.log('USMAN-STICKER ERROR:', it.file, e && e.message);
        }
    }
    if (!sent) return reply('❌ Koi sticker nahi bheja ja saka. `assets/stickers/usman-md/` folder check karo.');
});
