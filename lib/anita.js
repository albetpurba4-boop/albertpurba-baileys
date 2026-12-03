/**
 * lib/anita.js — Modul helper gaya anitabaileys (reusable)
 * ========================================================
 * Helper kirim album, kirim kontak, kirim media, dan unduh media —
 * meniru fitur anitabaileys (library socket ESM berbasis Baileys 7.x),
 * tapi DIIMPLEMENTASI ULANG supaya jalan di socket alberthost-baileys
 * yang dipakai bot ini. Bot TIDAK pindah socket; anitabaileys sendiri
 * TIDAK di-install (pilihannya Albert: opsi 2, 3 Des 2026).
 *
 * DASAR VERIFIKASI — dibaca langsung dari kode alberthost-baileys
 * v1.0.5 yang ter-install:
 *  - Album: `sock.sendMessage(jid, { album: [{ image }, { video }], caption })`
 *    didukung native (lib/Socket/messages-send.js:758) — library relay
 *    dulu header albumMessage, lalu kirim tiap media dengan
 *    messageAssociation ke album. Item album HANYA gambar/video;
 *    item lain (audio/dokumen) TIDAK dikirim benar oleh library
 *    (loop-nya memakai mediaMsg sebelumnya) — makanya helper ini
 *    memvalidasi tiap item dulu.
 *  - Kontak: `sock.sendMessage(jid, { contacts: { displayName, contacts } })`
 *    (lib/Utils/messages.js:593) — 1 kontak jadi contactMessage,
 *    >1 jadi contactsArrayMessage. Satu kontak = { displayName, vcard }.
 *  - Unduh media: `downloadMediaMessage(pesan, 'buffer', {}, ctx)`
 *    (lib/Utils/messages.js:1844, export terverifikasi). Tanpa ctx,
 *    tidak ada reupload otomatis saat media kedaluwarsa.
 *  - Kirim media: bentuk standar Baileys { image | video | audio |
 *    document } + caption — URL dikirim sebagai { url }, file lokal
 *    dibaca jadi Buffer dulu (Baileys tidak bisa fetch path lokal).
 *
 * YANG TIDAK ADA DI SINI (butuh socket anita asli):
 *  - LID -> nomor (lidToPN/resolvePN/pickPN), getName, mode public/self,
 *    dan makeInMemoryStore. Kalau nanti butuh, itu berarti pindah socket.
 *
 * TAMBAHAN 3 Des 2026 (19:06) — sisa fitur anitabaileys, juga
 * diimplementasi ulang di socket alberthost (bagian 2, di bawah):
 * InMemoryStore (simpan pesan/kontak/grup di memori + petakan LID ke
 * nomor dari pesan masuk), decodeJid, dapatkanNama, lidKeNomor /
 * resolvePN / pickPN, kirimTeks / balas, dan mode public/self
 * (settings.MODE + guard apakahBolehProses, di-wire di index.js).
 * JUJUR: petakan LID->nomor hanya terisi kalau WhatsApp menyertakan
 * nomornya di pesan (remoteJidAlt / participantPn) — kalau tidak ada,
 * resolvePN mengembalikan null, bukan nomor tebakan.
 *
 * CONTOH PEMAKAIAN — contoh saja, BUKAN command aktif di bot:
 *
 *   const { kirimMedia, kirimAlbum, kirimKontak, unduhMedia } = require('./lib/anita')
 *
 *   // Kirim gambar dari URL + caption:
 *   await kirimMedia(sock, jid, 'https://contoh.com/foto.jpg', { caption: 'Hai!' })
 *   // Kirim audio sebagai voice note:
 *   await kirimMedia(sock, jid, bufferAudio, { jenis: 'audio', ptt: true })
 *   // Kirim album 2 foto:
 *   await kirimAlbum(sock, jid, [
 *       { media: 'https://contoh.com/a.jpg' },
 *       { media: 'https://contoh.com/b.jpg', caption: 'Foto 2' }
 *   ], { caption: 'Albumku' })
 *   // Kirim kontak:
 *   await kirimKontak(sock, jid, [{ nama: 'Albert Purba', nomor: '6281337667068' }])
 *   // Unduh media dari pesan masuk (balik Buffer):
 *   const buf = await unduhMedia(sock, msg)
 */

'use strict'

const fs = require('node:fs')
const { fromBuffer } = require('file-type')
const { downloadMediaMessage, jidNormalizedUser } = require('alberthost-baileys')

/** Batas aman item album (batas asli ditentukan WhatsApp). */
const MAKS_ITEM_ALBUM = 10

const JENIS_MEDIA = ['gambar', 'video', 'audio', 'dokumen']

function normalisasiNomor(nomor) {
    const digit = String(nomor || '').replace(/\D/g, '')
    if (!digit) throw new Error('kirimKontak: nomor tidak boleh kosong')
    if (digit.startsWith('0')) return '62' + digit.slice(1)
    return digit
}

function jenisDariMime(mime) {
    if (!mime) return null
    if (mime.startsWith('image/')) return 'gambar'
    if (mime.startsWith('video/')) return 'video'
    if (mime.startsWith('audio/')) return 'audio'
    return 'dokumen'
}

function jenisDariEkstensi(ext) {
    const e = String(ext || '').toLowerCase()
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(e)) return 'gambar'
    if (['mp4', 'mov', 'mkv', 'webm', '3gp'].includes(e)) return 'video'
    if (['mp3', 'ogg', 'opus', 'm4a', 'wav', 'aac'].includes(e)) return 'audio'
    if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'zip', 'txt'].includes(e)) return 'dokumen'
    return null
}

async function deteksiJenis(media, jenisDipaksa) {
    if (jenisDipaksa) {
        if (!JENIS_MEDIA.includes(jenisDipaksa)) {
            throw new Error(`jenis harus salah satu: ${JENIS_MEDIA.join(', ')} (dapat: ${jenisDipaksa})`)
        }
        return jenisDipaksa
    }
    if (Buffer.isBuffer(media)) {
        try {
            const t = await fromBuffer(media)
            if (t) return jenisDariMime(t.mime)
        } catch (e) { /* lanjut ke null */ }
        return null
    }
    if (typeof media === 'string') {
        const m = media.toLowerCase().match(/\.([a-z0-9]+)(?:[?#]|$)/)
        if (m) return jenisDariEkstensi(m[1])
        return null
    }
    return null
}

async function mimeDariMedia(media) {
    if (Buffer.isBuffer(media)) {
        try {
            const t = await fromBuffer(media)
            if (t) return t.mime
        } catch (e) { /* lanjut default */ }
    }
    return null
}

/**
 * Ubah media (URL string / path file lokal / Buffer) jadi input yang
 * dimengerti Baileys: { url } untuk URL, Buffer untuk file lokal/Buffer.
 */
function siapkanInputMedia(media, namaHelper) {
    if (Buffer.isBuffer(media)) return media
    if (typeof media === 'string') {
        if (/^https?:\/\//i.test(media)) return { url: media }
        if (fs.existsSync(media)) return fs.readFileSync(media)
        throw new Error(`${namaHelper}: file tidak ditemukan: ${media}`)
    }
    throw new Error(`${namaHelper}: media harus URL string, path file, atau Buffer`)
}

/**
 * Kirim gambar / video / audio / dokumen.
 * @param {object} sock - socket alberthost-baileys
 * @param {string} jid - tujuan
 * @param {string|Buffer} media - URL, path file lokal, atau Buffer
 * @param {object} [opsi] - { caption?, jenis? ('gambar'|'video'|'audio'|'dokumen'), namaFile?, mimetype?, ptt? (audio jadi voice note) }
 * @param {object} [pesanDikutip] - pesan yang di-quote (boleh kosong)
 */
async function kirimMedia(sock, jid, media, opsi, pesanDikutip) {
    if (media === undefined || media === null || media === '') {
        throw new Error('kirimMedia: media tidak boleh kosong')
    }
    const jenis = await deteksiJenis(media, opsi?.jenis)
    if (!jenis) {
        throw new Error('kirimMedia: jenis media tidak bisa ditebak dari URL/ekstensi ini — isi opsi.jenis (gambar/video/audio/dokumen)')
    }
    const input = siapkanInputMedia(media, 'kirimMedia')
    const isi = {}
    if (jenis === 'gambar') {
        isi.image = input
        if (opsi?.caption) isi.caption = opsi.caption
    } else if (jenis === 'video') {
        isi.video = input
        if (opsi?.caption) isi.caption = opsi.caption
    } else if (jenis === 'audio') {
        isi.audio = input
        isi.mimetype = opsi?.mimetype || (await mimeDariMedia(media)) || 'audio/mpeg'
        if (opsi?.ptt) isi.ptt = true
    } else {
        isi.document = input
        isi.fileName = opsi?.namaFile || 'file'
        isi.mimetype = opsi?.mimetype || (await mimeDariMedia(media)) || 'application/octet-stream'
        if (opsi?.caption) isi.caption = opsi.caption
    }
    return sock.sendMessage(jid, isi, pesanDikutip ? { quoted: pesanDikutip } : {})
}

/**
 * Kirim album (beberapa gambar/video dalam satu grup).
 * @param {object} sock - socket alberthost-baileys
 * @param {string} jid - tujuan
 * @param {Array} item - [{ media (URL/path/Buffer), caption?, jenis? }] (1-10, gambar/video saja)
 * @param {object} [opsi] - { caption? (caption album, dipakai di item pertama kalau item itu belum punya caption) }
 * @param {object} [pesanDikutip] - pesan yang di-quote (boleh kosong)
 */
async function kirimAlbum(sock, jid, item, opsi, pesanDikutip) {
    if (!Array.isArray(item) || item.length < 1) {
        throw new Error('kirimAlbum: item harus berisi 1-10 media { media, caption? }')
    }
    if (item.length > MAKS_ITEM_ALBUM) {
        throw new Error(`kirimAlbum: maksimal ${MAKS_ITEM_ALBUM} item (kamu mengirim ${item.length})`)
    }
    const album = []
    for (const it of item) {
        if (!it || it.media === undefined || it.media === null || it.media === '') {
            throw new Error('kirimAlbum: setiap item wajib punya media (URL/path/Buffer)')
        }
        const jenis = await deteksiJenis(it.media, it.jenis)
        if (jenis !== 'gambar' && jenis !== 'video') {
            throw new Error('kirimAlbum: album hanya menerima gambar/video (bukan audio/dokumen)')
        }
        const entri = { [jenis === 'gambar' ? 'image' : 'video']: siapkanInputMedia(it.media, 'kirimAlbum') }
        if (it.caption) entri.caption = it.caption
        album.push(entri)
    }
    const isi = { album }
    if (opsi?.caption) isi.caption = opsi.caption
    return sock.sendMessage(jid, isi, pesanDikutip ? { quoted: pesanDikutip } : {})
}

function buatVcard(nama, nomor) {
    const waid = normalisasiNomor(nomor)
    return [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `N:${nama}`,
        `FN:${nama}`,
        `TEL;TYPE=CELL;waid=${waid}:+${waid}`,
        'END:VCARD'
    ].join('\n')
}

/**
 * Kirim kontak (1 kontak = kartu kontak, >1 = daftar kontak).
 * @param {object} sock - socket alberthost-baileys
 * @param {string} jid - tujuan
 * @param {Array} kontak - [{ nama, nomor }] (nomor boleh 08xx / +62 / 62xx)
 * @param {object} [pesanDikutip] - pesan yang di-quote (boleh kosong)
 */
async function kirimKontak(sock, jid, kontak, pesanDikutip) {
    if (!Array.isArray(kontak) || kontak.length < 1) {
        throw new Error('kirimKontak: kontak harus berisi minimal 1 { nama, nomor }')
    }
    for (const k of kontak) {
        if (!k.nama || !k.nomor) throw new Error('kirimKontak: setiap kontak wajib punya nama dan nomor')
    }
    const isi = {
        contacts: {
            displayName: kontak[0].nama,
            contacts: kontak.map((k) => ({ displayName: k.nama, vcard: buatVcard(k.nama, k.nomor) }))
        }
    }
    return sock.sendMessage(jid, isi, pesanDikutip ? { quoted: pesanDikutip } : {})
}

const JENIS_PESAN_MEDIA = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage']

/**
 * Unduh media dari pesan masuk, kembali sebagai Buffer.
 * Butuh pesan media asli (gambar/video/audio/dokumen/stiker) — pesan
 * teks biasa ditolak dengan error yang jelas. Tanpa ctx reupload:
 * media yang sudah kedaluwarsa di server akan gagal diunduh.
 * @param {object} sock - socket alberthost-baileys
 * @param {object} pesan - WAMessage masuk (punya .message)
 * @returns {Promise<Buffer>} isi media
 */
async function unduhMedia(sock, pesan) {
    const isi = (pesan && pesan.message) || {}
    const kunciMedia = Object.keys(isi).find((k) => JENIS_PESAN_MEDIA.includes(k))
    if (!kunciMedia) {
        throw new Error('unduhMedia: pesan ini bukan pesan media (gambar/video/audio/dokumen/stiker)')
    }
    const ctx = {}
    if (sock && sock.logger) ctx.logger = sock.logger
    if (sock && typeof sock.reuploadRequest === 'function') {
        ctx.reuploadRequest = (m) => sock.reuploadRequest(m)
    }
    return downloadMediaMessage(pesan, 'buffer', {}, Object.keys(ctx).length ? ctx : undefined)
}

/* ==================================================================
   BAGIAN 2 — sisa fitur gaya anitabaileys (3 Des 2026, 19:06).
   Semua diimplementasi ulang di socket alberthost; anitabaileys
   sendiri TIDAK di-install dan bot TIDAK pindah socket.
   ================================================================== */

/**
 * Normalisasi JID: buang sufiks perangkat (62813:5@... -> 62813@...).
 * Pakai jidNormalizedUser dari library (bukan karangan sendiri).
 */
function decodeJid(jid) {
    if (!jid || typeof jid !== 'string') return jid
    try {
        return jidNormalizedUser(jid)
    } catch (e) {
        return jid
    }
}

/**
 * Store pesan/kontak/grup di memori (gaya anitabaileys makeInMemoryStore).
 * Diikat ke socket lewat bind(sock) — store mendengarkan event socket.
 * Pesan per chat dibatasi (default 100 terakhir) supaya memori HP aman.
 * Peta LID->nomor terisi OTOMATIS dari pesan masuk kalau WhatsApp
 * menyertakan nomornya (remoteJidAlt / participantPn).
 */
class InMemoryStore {
    constructor(opsi) {
        this.maksPesanPerChat = opsi?.maksPesanPerChat || 100
        this.pesan = new Map()      // jid -> Map(idPesan -> msg)
        this.kontak = new Map()     // jid -> { id, name, notify, ... }
        this.grup = new Map()       // jid -> metadata grup
        this.lidKeNomor = new Map() // jid @lid -> jid @s.whatsapp.net
    }

    bind(sock) {
        if (!sock?.ev?.on) throw new Error('InMemoryStore.bind: sock harus punya sock.ev.on')
        sock.ev.on('messages.upsert', ({ messages }) => {
            for (const m of messages || []) this.simpanPesan(m)
        })
        sock.ev.on('contacts.update', (updates) => {
            for (const u of updates || []) this.simpanKontak(u)
        })
        sock.ev.on('contacts.upsert', (contacts) => {
            for (const c of contacts || []) this.simpanKontak(c)
        })
        sock.ev.on('groups.update', (updates) => {
            for (const u of updates || []) this.simpanGrup(u)
        })
        sock.ev.on('groups.upsert', (groups) => {
            for (const g of groups || []) this.simpanGrup(g)
        })
        return this
    }

    simpanPesan(msg) {
        const jid = msg?.key?.remoteJid
        if (!jid || !msg?.key?.id) return
        const alt = msg.key.remoteJidAlt
        if (alt && jid.endsWith('@lid')) this.lidKeNomor.set(jid, alt)
        const pn = msg.key.participantPn
        const part = msg.key.participant
        if (pn && part && part.endsWith('@lid')) this.lidKeNomor.set(part, pn)
        let chat = this.pesan.get(jid)
        if (!chat) {
            chat = new Map()
            this.pesan.set(jid, chat)
        }
        chat.set(msg.key.id, msg)
        while (chat.size > this.maksPesanPerChat) {
            chat.delete(chat.keys().next().value) // buang pesan tertua
        }
    }

    simpanKontak(kontak) {
        const jid = kontak?.id
        if (!jid) return
        this.kontak.set(jid, { ...(this.kontak.get(jid) || {}), ...kontak })
    }

    simpanGrup(grup) {
        const jid = grup?.id
        if (!jid) return
        this.grup.set(jid, { ...(this.grup.get(jid) || {}), ...grup })
    }

    ambilPesan(jid, idPesan) {
        return this.pesan.get(jid)?.get(idPesan) || null
    }

    ambilDaftarPesan(jid) {
        return [...(this.pesan.get(jid)?.values() || [])]
    }

    ambilKontak(jid) {
        return this.kontak.get(decodeJid(jid)) || this.kontak.get(jid) || null
    }

    ambilGrup(jid) {
        return this.grup.get(jid) || null
    }

    ambilNomorDariLid(lidJid) {
        return this.lidKeNomor.get(lidJid) || null
    }
}

/**
 * Ambil nama tampilan untuk sebuah JID: nama kontak di store dulu,
 * lalu judul grup (via sock.groupMetadata / store), terakhir nomornya.
 * @param {InMemoryStore} [store]
 * @param {object} [sock] - socket (dipakai groupMetadata untuk grup)
 */
async function dapatkanNama(store, sock, jid) {
    const j = decodeJid(jid)
    const kontak = store?.ambilKontak(j)
    if (kontak?.name || kontak?.notify) return kontak.name || kontak.notify
    if (j.endsWith('@g.us')) {
        if (sock?.groupMetadata) {
            try {
                const meta = await sock.groupMetadata(j)
                if (meta?.subject) return meta.subject
            } catch (e) { /* lanjut ke store */ }
        }
        const grup = store?.ambilGrup(j)
        if (grup?.subject) return grup.subject
    }
    return j.split('@')[0].split(':')[0] || jid
}

/**
 * LID -> nomor dari peta store. Kalau jid-nya sudah nomor, dikembalikan
 * apa adanya. Kalau tidak ketemu di peta, null (bukan tebakan).
 */
function lidKeNomor(store, lidJid) {
    if (!lidJid) return null
    const j = String(lidJid)
    if (j.endsWith('@s.whatsapp.net')) return j
    return store?.ambilNomorDariLid(j) || null
}

/**
 * Selesaikan sebuah JID menjadi nomor (@s.whatsapp.net).
 * Async mengikuti bentuk anita (resolvePN), isinya lookup store.
 */
async function resolvePN(sock, store, jid) {
    const j = String(jid || '')
    if (!j) return null
    if (j.endsWith('@s.whatsapp.net')) return j
    return lidKeNomor(store, j)
}

/**
 * Pilih JID nomor dari beberapa JID (LID dilewati). Null kalau tidak ada.
 */
function pickPN(jids) {
    if (!Array.isArray(jids)) return null
    return jids.find((j) => typeof j === 'string' && j.endsWith('@s.whatsapp.net')) || null
}

/**
 * Kirim teks biasa (gaya anita sendText).
 */
async function kirimTeks(sock, jid, teks, pesanDikutip) {
    if (!teks) throw new Error('kirimTeks: teks tidak boleh kosong')
    return sock.sendMessage(jid, { text: teks }, pesanDikutip ? { quoted: pesanDikutip } : {})
}

/**
 * Balas pesan masuk dengan teks (gaya anita reply).
 */
async function balas(sock, pesan, teks) {
    const jid = pesan?.key?.remoteJid
    if (!jid) throw new Error('balas: pesan tidak punya remoteJid')
    return kirimTeks(sock, jid, teks, pesan)
}

/**
 * Guard mode public/self (gaya anita sock.public).
 *  - mode 'public' (default): proses semua pesan KECUALI pesan sendiri.
 *  - mode 'self': HANYA pesan dari akun bot sendiri yang diproses.
 * Dipakai di index.js (messages.upsert). Default 'public' = perilaku
 * bot saat ini, jadi tidak ada yang berubah kalau MODE tidak diisi.
 */
function apakahBolehProses(mode, msg) {
    if ((mode || 'public') === 'self') {
        return !!msg?.key?.fromMe
    }
    return !msg?.key?.fromMe
}

module.exports = {
    kirimMedia,
    kirimAlbum,
    kirimKontak,
    unduhMedia,
    kirimTeks,
    balas,
    decodeJid,
    dapatkanNama,
    lidKeNomor,
    resolvePN,
    pickPN,
    apakahBolehProses,
    InMemoryStore,
    MAKS_ITEM_ALBUM
}
