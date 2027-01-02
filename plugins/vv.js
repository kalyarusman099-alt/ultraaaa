// plugins/vv.js — View Once opener (Owner only)
// 2027 / Baileys 7.4 hardened: cache-first + multiple download paths + fixed mediaKey
const { cmd } = require('../usmano')
const { downloadContentFromMessage, downloadMediaMessage, jidNormalizedUser } = require('@whiskeysockets/baileys')
const vvcache = require('../lib/vvcache')

const SHORT_WORDS = new Set(['ok', 'theek', 'nice', 'good', 'acha', 'sahi', 'thanks'])
const WRAPPERS = ['viewOnceMessageV2', 'viewOnceMessageV2Extension', 'viewOnceMessage']
const OTHER_WRAPPERS = ['ephemeralMessage', 'documentWithCaptionMessage', 'editedMessage']

const unwrap = (message) => {
    let msg = message
    let viewOnce = false
    for (let i = 0; i < 8 && msg; i++) {
        let inner = null
        for (const k of WRAPPERS) {
            if (msg[k]?.message) { inner = msg[k].message; viewOnce = true; break }
            if (msg[k] && (msg[k].imageMessage || msg[k].videoMessage || msg[k].audioMessage)) {
                inner = msg[k]; viewOnce = true; break
            }
        }
        if (!inner) {
            for (const k of OTHER_WRAPPERS) if (msg[k]?.message) { inner = msg[k].message; break }
        }
        if (!inner) break
        msg = inner
    }
    return { msg, viewOnce }
}

const ownerJid = (conn) => {
    try { return jidNormalizedUser(conn.user.id) } catch (_) {}
    return String((conn.user && conn.user.id) || '').split(':')[0].split('@')[0] + '@s.whatsapp.net'
}

const toBuf = vvcache.toBuf || ((v) => {
    if (!v) return v
    if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.from(v)
    if (typeof v === 'string') try { return Buffer.from(v, 'base64') } catch (_) { return v }
    if (v.type === 'Buffer' && Array.isArray(v.data)) return Buffer.from(v.data)
    if (typeof v === 'object') {
        const vals = Object.values(v)
        if (vals.length && vals.every(n => typeof n === 'number')) return Buffer.from(vals)
    }
    return v
})

const fixMedia = vvcache.fixMedia || ((media) => {
    const out = { ...media }
    for (const k of ['mediaKey', 'fileSha256', 'fileEncSha256']) if (out[k]) out[k] = toBuf(out[k])
    if (!out.url && out.directPath) {
        const dp = String(out.directPath)
        out.url = dp.startsWith('http') ? dp : ('https://mmg.whatsapp.net' + (dp.startsWith('/') ? dp : '/' + dp))
    }
    return out
})

const getCtx = (mek) => {
    let msg = mek?.message
    for (let i = 0; i < 6 && msg; i++) {
        for (const k of Object.keys(msg)) {
            if (msg[k]?.contextInfo?.quotedMessage) return msg[k].contextInfo
        }
        msg = msg.ephemeralMessage?.message || msg.viewOnceMessageV2?.message || msg.viewOnceMessage?.message
    }
    return null
}

const prettyFrom = (ctx, m, from) => {
    const p = ctx?.participant || (m.quoted && (m.quoted.sender || m.quoted.participant)) || ''
    const num = String(p || from).split('@')[0].split(':')[0]
    return from.endsWith('@g.us') ? `${num} (group)` : num
}

cmd({
    pattern: "vv",
    alias: ["viewonce", "view", "open", "savevo", "vv3", "getvv", "savemedia", ...SHORT_WORDS],
    desc: "Retrieve view-once media into your own DM (Owner only)",
    category: "owner",
    filename: __filename
},
async (conn, mek, m, { from, q, isCreator, reply, command }) => {
    const word = String(command || 'vv').toLowerCase()
    const quiet = SHORT_WORDS.has(word)
    const me = ownerJid(conn)
    try {
        if (!isCreator) {
            if (!quiet) return reply("*YEH COMMAND SIRF BOT OWNER KE LIYE HAI 😎*")
            return
        }

        // .vv keywords | .vv add <word> | .vv remove <word>
        if (!quiet && q && await require('./vv-keywords').handleSub(conn, mek, m, { q, reply })) return

        const ctx = getCtx(mek)
        const stanzaId = ctx?.stanzaId || m.quoted?.id || m.quoted?.key?.id

        // 0) CACHE FIRST — view-once aate hi save ho chuka hota hai
        const cached = await vvcache.get(conn, stanzaId).catch(() => null)
        if (cached) {
            if (!quiet) conn.sendMessage(from, { react: { text: '🥺', key: mek.key } }).catch(() => {})
            const num = String(cached.sender || cached.chat).split('@')[0].split(':')[0]
            const who = String(cached.chat).endsWith('@g.us') ? `${num} (group)` : num
            const cap = ((cached.caption || '') + `\n\n👁️ From: ${who}`).trim()
            let out
            if (cached.kind === 'image') out = { image: cached.buffer, caption: cap }
            else if (cached.kind === 'video') out = { video: cached.buffer, caption: cap, mimetype: cached.mimetype || 'video/mp4' }
            else out = { audio: cached.buffer, mimetype: cached.mimetype || 'audio/mp4', ptt: !!cached.ptt }
            await conn.sendMessage(me, out)
            if (cached.kind === 'audio') await conn.sendMessage(me, { text: `👁️ Voice/audio from: ${who}` })
            if (!quiet) conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {})
            return
        }

        const rawQuoted = ctx?.quotedMessage || m.quoted?.message || m.quoted?.msg
        if (!rawQuoted) {
            if (quiet) return
            return reply("*🥺 KISI VIEW ONCE PHOTO / VIDEO / AUDIO KO REPLY KARO*\n\n_Tip: Bot online hone ke baad aane wale view-once auto-cache hote hain._")
        }

        let { msg, viewOnce } = unwrap(rawQuoted)
        let type = Object.keys(msg || {}).find(k => /^(image|video|audio)Message$/.test(k))

        // quoted copy se mediaKey gayab ho sakta hai → store se original lo
        if (type && msg[type] && !msg[type].mediaKey && !msg[type].directPath && typeof conn.loadStoredMessage === 'function') {
            try {
                const stored = stanzaId ? await conn.loadStoredMessage(from, stanzaId) : null
                if (stored?.message) {
                    const u = unwrap(stored.message)
                    const t2 = Object.keys(u.msg || {}).find(k => /^(image|video|audio)Message$/.test(k))
                    if (t2 && (u.msg[t2].mediaKey || u.msg[t2].directPath)) {
                        msg = u.msg
                        type = t2
                        viewOnce = viewOnce || u.viewOnce
                    }
                }
            } catch (_) {}
        }

        if (!type) {
            if (quiet) return
            return reply("*🥺 Is message mein image/video/audio nahi mili (view-once ho to bot online pe aana chahiye tha).*")
        }

        let media = fixMedia(msg[type])
        const kind = type.replace('Message', '')
        const why = []
        let buffer = null

        // 1) downloadContentFromMessage
        try {
            const stream = await downloadContentFromMessage(media, kind)
            const chunks = []
            for await (const c of stream) chunks.push(c)
            buffer = Buffer.concat(chunks)
        } catch (e1) {
            why.push('1: ' + e1.message)
        }

        // 2) downloadMediaMessage + reupload
        if (!buffer || !buffer.length) {
            try {
                const fake = {
                    key: { remoteJid: from, id: stanzaId, participant: ctx?.participant, fromMe: false },
                    message: { [type]: media }
                }
                buffer = await downloadMediaMessage(fake, 'buffer', {}, {
                    logger: { level: 'silent', child: () => ({ level: 'silent', child: () => ({}) }) },
                    reuploadRequest: conn.updateMediaMessage ? conn.updateMediaMessage.bind(conn) : undefined
                })
                if (buffer) buffer = Buffer.from(buffer)
            } catch (e2) {
                why.push('2: ' + e2.message)
            }
        }

        // 3) framework download
        if (!buffer || !buffer.length) {
            try {
                if (m.quoted && typeof m.quoted.download === 'function') buffer = await m.quoted.download()
            } catch (e3) {
                why.push('3: ' + e3.message)
            }
        }

        if (!buffer || !buffer.length) {
            const info = `type=${type} mediaKey=${!!media.mediaKey} directPath=${!!media.directPath} url=${!!media.url}`
            throw new Error(
                (!media.mediaKey
                    ? "Ye view-once bot ne aate waqt save nahi kiya (bot restart se pehle aaya tha, ya bohat bada tha). Ab se aane wale view-once khud save honge. "
                    : "Download fail: media expire / open ho chuki ho sakti hai. ") +
                info + (why.length ? " | " + why.join(" | ") : "")
            )
        }

        const caption = ((media.caption || "") + `\n\n👁️ From: ${prettyFrom(ctx, m, from)}`).trim()
        let content
        if (kind === 'image') content = { image: buffer, caption }
        else if (kind === 'video') content = { video: buffer, caption, mimetype: media.mimetype || 'video/mp4' }
        else content = { audio: buffer, mimetype: media.mimetype || "audio/mp4", ptt: !!media.ptt }

        await conn.sendMessage(me, content)
        if (!quiet) conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {})
        if (kind === 'audio') await conn.sendMessage(me, { text: `👁️ Voice/audio from: ${prettyFrom(ctx, m, from)}` })
    } catch (e) {
        console.log("VV ERROR:", e)
        const errText = "*❌ VIEW ONCE OPEN KARNE ME ERROR AYA 🥺*\n_" + (e.message || e) + "_"
        try { await conn.sendMessage(me, { text: errText }) } catch (_) {}
        if (!quiet && from !== me) {
            try { await conn.sendMessage(from, { text: errText }, { quoted: mek }) } catch (_) {}
        }
    }
})
