/**
 * lib/buttons.js — Modul support tombol interaktif (reusable)
 * ============================================================
 * Helper untuk mengirim pesan interaktif + merutekan klik tombol
 * ke handler command yang sama seperti kalau user mengetik command-nya.
 *
 * FORMAT YANG DIPAKAI — sudah diverifikasi langsung di kode
 * alberthost-baileys v1.0.5 yang ter-install (lib/Utils/messages.js):
 *  1. Reply buttons klasik  -> { text, footer, buttons: [...] }
 *     Library membangunnya jadi `buttonsMessage`. Maksimal 3 tombol.
 *     Bentuk satu tombol: { buttonId, buttonText: { displayText }, type: 1 }
 *     (type dipaksa jadi RESPONSE oleh library, jadi angka 1 di sini aman.)
 *  2. List message         -> { text, buttonText, sections: [...] }
 *     Library membangunnya jadi `listMessage` (single-select).
 *     Bentuk satu baris: { title, rowId, description }
 *  Formatnya SAMA PERSIS dengan yang dipakai di starter lilys-baileys
 *  sebelumnya — tidak ada yang berubah di kedua helper ini saat pindah
 *  library.
 *
 *  CATATAN: paket ini JUGA mendukung InteractiveMessage v2 lewat kunci
 *  `interactiveButtons` (nativeFlowMessage). Modul ini sengaja TIDAK
 *  memakainya: bentuk balasan klik v2 (interactiveResponseMessage)
 *  tidak bisa diverifikasi tanpa sesi WhatsApp aktif, dan helper yang
 *  tidak teruji dilarang masuk ke bot ini. Kalau nanti butuh, bentuk
 *  kirimnya: { text, interactiveButtons: [{ name, buttonParamsJson }] }.
 *
 * Balasan klik yang dikenali (di pesan masuk):
 *  - buttonsResponseMessage.selectedButtonId   (reply buttons klasik)
 *  - templateButtonReplyMessage.selectedId     (template buttons)
 *  - listResponseMessage.singleSelectReply.selectedRowId (list message)
 *
 * CONTOH PEMAKAIAN — contoh saja, BUKAN command aktif di bot.
 * Tinggal panggil helper ini dari command buatanmu sendiri:
 *
 *   const { kirimTombolBalasan, kirimDaftar } = require('./lib/buttons')
 *
 *   // 1) Pesan bertombol: ID tombol = command yang dijalankan saat diklik.
 *   //    (Pastikan ID-nya sama dengan teks command, mis. '.ping'.)
 *   await kirimTombolBalasan(sock, jid, {
 *       teks: 'Pilih salah satu:',
 *       footer: 'AlbertBot',
 *       tombol: [
 *           { id: '.ping', label: '🏓 Ping' },
 *           { id: '.owner', label: '👑 Owner' },
 *           { id: '.menu', label: '📋 Menu' }
 *       ]
 *   }, msg)
 *
 *   // 2) List message (bisa banyak pilihan, dikelompokkan per seksi):
 *   await kirimDaftar(sock, jid, {
 *       teks: 'Pilih paket panel:',
 *       tombolDaftar: 'Lihat Paket',
 *       judul: 'Paket Panel',
 *       footer: 'Albert Hostinger',
 *       sections: [
 *           {
 *               judul: 'Panel Umum',
 *               baris: [
 *                   { id: 'panel-1gb', judul: 'Panel 1GB', deskripsi: 'Rp1.000' },
 *                   { id: 'panel-2gb', judul: 'Panel 2GB', deskripsi: 'Rp2.000' }
 *               ]
 *           }
 *       ]
 *   }, msg)
 *
 *   // 3) Klik tombol/baris list otomatis masuk ke handler command yang
 *   //    sama (wiring sudah ada di index.js, messages.upsert ->
 *   //    tanganiKlikTombol). ID yang diklik diteruskan apa adanya,
 *   //    jadi tangani seperti teks command biasa.
 */

'use strict'

/** Batas tombol reply buttons klasik di WhatsApp: maksimal 3. */
const MAKS_TOMBOL_BALASAN = 3

/**
 * Ambil ID tombol/baris yang diklik user dari pesan masuk.
 * Kembalikan string ID, atau null kalau pesannya bukan klik tombol/list.
 */
function ambilTombolYangDipilih(pesan) {
    const m = (pesan && pesan.message) || {}
    return (
        m.buttonsResponseMessage?.selectedButtonId ||
        m.templateButtonReplyMessage?.selectedId ||
        m.listResponseMessage?.singleSelectReply?.selectedRowId ||
        null
    )
}

/**
 * Kirim pesan dengan reply buttons klasik.
 * @param {object} sock - socket alberthost-baileys
 * @param {string} jid - tujuan (mis. msg.key.remoteJid)
 * @param {object} opsi - { teks, footer?, tombol: [{ id, label }] } (1-3 tombol)
 * @param {object} [pesanDikutip] - pesan yang di-quote (boleh kosong)
 */
async function kirimTombolBalasan(sock, jid, opsi, pesanDikutip) {
    const tombol = opsi?.tombol || []
    if (!Array.isArray(tombol) || tombol.length < 1) {
        throw new Error('kirimTombolBalasan: tombol harus berisi 1-3 item { id, label }')
    }
    if (tombol.length > MAKS_TOMBOL_BALASAN) {
        throw new Error(`kirimTombolBalasan: maksimal ${MAKS_TOMBOL_BALASAN} tombol (kamu mengirim ${tombol.length}); pakai kirimDaftar untuk pilihan lebih banyak`)
    }
    for (const t of tombol) {
        if (!t.id || !t.label) throw new Error('kirimTombolBalasan: setiap tombol wajib punya id dan label')
    }

    const isi = {
        text: opsi.teks || 'Pilih salah satu:',
        buttons: tombol.map((t) => ({
            buttonId: t.id,
            buttonText: { displayText: t.label },
            type: 1
        }))
    }
    if (opsi.footer) isi.footer = opsi.footer

    return sock.sendMessage(jid, isi, pesanDikutip ? { quoted: pesanDikutip } : {})
}

/**
 * Kirim list message (daftar pilihan, bisa banyak, dikelompokkan per seksi).
 * @param {object} sock - socket alberthost-baileys
 * @param {string} jid - tujuan
 * @param {object} opsi - { teks, tombolDaftar, judul?, footer?, sections: [{ judul, baris: [{ id, judul, deskripsi? }] }] }
 * @param {object} [pesanDikutip] - pesan yang di-quote (boleh kosong)
 */
async function kirimDaftar(sock, jid, opsi, pesanDikutip) {
    const sections = opsi?.sections || []
    if (!Array.isArray(sections) || sections.length < 1) {
        throw new Error('kirimDaftar: sections harus berisi minimal 1 seksi { judul, baris: [...] }')
    }
    const sectionsLib = sections.map((s) => {
        if (!Array.isArray(s.baris) || s.baris.length < 1) {
            throw new Error('kirimDaftar: setiap seksi wajib punya minimal 1 baris { id, judul }')
        }
        return {
            title: s.judul || '',
            rows: s.baris.map((b) => {
                if (!b.id || !b.judul) throw new Error('kirimDaftar: setiap baris wajib punya id dan judul')
                const baris = { title: b.judul, rowId: b.id }
                if (b.deskripsi) baris.description = b.deskripsi
                return baris
            })
        }
    })

    const isi = {
        text: opsi.teks || 'Pilih salah satu:',
        buttonText: opsi.tombolDaftar || 'Lihat Pilihan',
        sections: sectionsLib
    }
    if (opsi.judul) isi.title = opsi.judul
    if (opsi.footer) isi.footer = opsi.footer

    return sock.sendMessage(jid, isi, pesanDikutip ? { quoted: pesanDikutip } : {})
}

/**
 * Tangani pesan masuk yang ternyata klik tombol / pilihan list.
 * Kalau pesan berisi ID tombol, jalankan handler command dengan ID itu
 * (persis seperti user mengetik command tersebut).
 * @param {object} sock - socket (diteruskan ke handler bila perlu)
 * @param {object} msg - pesan masuk (WAMessage)
 * @param {function} jalankanCommand - async (idTombol) => ... ; dipanggil dengan ID tombol
 * @returns {Promise<boolean>} true kalau pesan ini adalah klik tombol dan sudah ditangani
 */
async function tanganiKlikTombol(sock, msg, jalankanCommand) {
    const idDipilih = ambilTombolYangDipilih(msg)
    if (!idDipilih) return false
    await jalankanCommand(idDipilih)
    return true
}

module.exports = {
    ambilTombolYangDipilih,
    kirimTombolBalasan,
    kirimDaftar,
    tanganiKlikTombol,
    MAKS_TOMBOL_BALASAN
}
