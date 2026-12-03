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
const { downloadMediaMessage } = require('alberthost-baileys')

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

module.exports = {
    kirimMedia,
    kirimAlbum,
    kirimKontak,
    unduhMedia,
    MAKS_ITEM_ALBUM
}
