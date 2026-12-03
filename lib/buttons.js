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
 *  `interactiveButtons` (nativeFlowMessage). Sejak 3 Des 2026, v2 DIPAKAI
 *  lewat `lilys-builder` (lihat helper `kirimTombolBuilder` /
 *  `kirimTombolBuilderV2` / `kirimCarouselBuilder` di bawah).
 *  API ASLI lilys-builder v4.7 BEDA dari README paketnya — README menulis
 *  `.text()/.button()/.row()` yang TIDAK ADA di kode; yang benar:
 *  `setBody/setTitle/setFooter`, `addReply(label, id)` (Button),
 *  `addButton(label, id)` (ButtonV2), `addCard(kartu)` (Carousel, kartu
 *  WAJIB ada gambar). Semua sudah dites dengan socket tiruan (mock):
 *  build + send jalan, payload `interactiveMessage` + `quick_reply`
 *  terbentuk benar. CATATAN PENTING:
 *   - `require('lilys-builder')` membuka koneksi jaringan sendiri saat
 *     dimuat (kemungkinan cek update otomatis) dan menahan proses Node
 *     tetap hidup — tidak masalah buat bot yang memang jalan terus.
 *   - Helper builder TIDAK bisa quote pesan (tidak ada opsi quoted).
 *   - Upload gambar carousel jalan lewat `sock.waUploadToServer` —
 *     butuh socket beneran, bukan mock.
 *   - Klik tombol builder dibaca dari
 *     `interactiveResponseMessage.nativeFlowResponseMessage.paramsJson`
 *     (JSON berisi id). Logika parse-nya dites dengan pesan tiruan;
 *     KLIK ASLI dari HP masih BELUM dites — verifikasi nyata menunggu
 *     pairing + kirim beneran.
 *
 * Balasan klik yang dikenali (di pesan masuk):
 *  - buttonsResponseMessage.selectedButtonId   (reply buttons klasik)
 *  - templateButtonReplyMessage.selectedId     (template buttons)
 *  - listResponseMessage.singleSelectReply.selectedRowId (list message)
 *  - interactiveResponseMessage.nativeFlowResponseMessage.paramsJson.id
 *    (klik tombol native-flow dari lilys-builder; parse JSON)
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
 *
 *   // 4) Tombol native-flow via lilys-builder (tidak bisa quote):
 *   const { kirimTombolBuilder, kirimCarouselBuilder } = require('./lib/buttons')
 *   await kirimTombolBuilder(sock, jid, {
 *       teks: 'Pilih salah satu:',
 *       footer: 'AlbertBot',
 *       tombol: [
 *           { id: '.ping', label: 'Ping' },
 *           { id: '.owner', label: 'Owner' }
 *       ]
 *   })
 *   // Carousel (gambar = URL string atau Buffer):
 *   await kirimCarouselBuilder(sock, jid, {
 *       teks: 'Katalog:',
 *       kartu: [
 *           { gambar: 'https://contoh.com/a.jpg', judul: 'Panel 1GB',
 *             teks: 'Rp1.000', tombol: [{ id: 'panel-1gb', label: 'Beli' }] }
 *       ]
 *   })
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
    const klasik = (
        m.buttonsResponseMessage?.selectedButtonId ||
        m.templateButtonReplyMessage?.selectedId ||
        m.listResponseMessage?.singleSelectReply?.selectedRowId ||
        null
    )
    if (klasik) return klasik
    // Klik tombol native-flow (lilys-builder): balasan datang sebagai
    // interactiveResponseMessage, id-nya ada di paramsJson (JSON).
    const paramsJson = m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson
    if (typeof paramsJson === 'string' && paramsJson) {
        try {
            const p = JSON.parse(paramsJson)
            if (p && typeof p.id === 'string' && p.id) return p.id
        } catch (e) { /* bukan JSON yang dikenal — lanjut null */ }
    }
    return null
}

/**
 * Muat lilys-builder secara malas (lazy). Kalau paketnya belum
 * ter-install, helper klasik di atas tetap jalan — hanya helper
 * builder yang melempar error yang jelas.
 */
function muatBuilder() {
    try {
        return require('lilys-builder')
    } catch (e) {
        throw new Error("lilys-builder belum ter-install di proyek ini (jalankan: npm install lilys-builder)")
    }
}

function validasiTombolBuilder(tombol, namaHelper, maks) {
    if (!Array.isArray(tombol) || tombol.length < 1) {
        throw new Error(`${namaHelper}: tombol harus berisi 1-${maks} item { id, label }`)
    }
    if (tombol.length > maks) {
        throw new Error(`${namaHelper}: maksimal ${maks} tombol (kamu mengirim ${tombol.length})`)
    }
    for (const t of tombol) {
        if (!t.id || !t.label) throw new Error(`${namaHelper}: setiap tombol wajib punya id dan label`)
    }
}

/**
 * Kirim pesan tombol native-flow via lilys-builder (Button).
 * TIDAK bisa quote pesan. Butuh socket alberthost-baileys yang sudah
 * terhubung (dipakai `relayMessage` di dalamnya).
 * @param {object} sock - socket alberthost-baileys
 * @param {string} jid - tujuan
 * @param {object} opsi - { teks, judul?, footer?, tombol: [{ id, label }] } (1-3 tombol)
 */
async function kirimTombolBuilder(sock, jid, opsi) {
    const Lily = muatBuilder()
    const tombol = opsi?.tombol || []
    validasiTombolBuilder(tombol, 'kirimTombolBuilder', MAKS_TOMBOL_BALASAN)
    const b = new Lily.Button(sock)
    b.setBody(opsi.teks || 'Pilih salah satu:')
    if (opsi.judul) b.setTitle(opsi.judul)
    if (opsi.footer) b.setFooter(opsi.footer)
    for (const t of tombol) b.addReply(t.label, t.id)
    return b.send(jid)
}

/** Batas aman tombol ButtonV2 (batas asli ditentukan WhatsApp). */
const MAKS_TOMBOL_BUILDER_V2 = 10

/**
 * Kirim pesan tombol native-flow via lilys-builder (ButtonV2,
 * untuk tombol lebih banyak dari 3). TIDAK bisa quote pesan.
 * @param {object} sock - socket alberthost-baileys
 * @param {string} jid - tujuan
 * @param {object} opsi - { teks, judul?, footer?, tombol: [{ id, label }] } (1-10 tombol)
 */
async function kirimTombolBuilderV2(sock, jid, opsi) {
    const Lily = muatBuilder()
    const tombol = opsi?.tombol || []
    validasiTombolBuilder(tombol, 'kirimTombolBuilderV2', MAKS_TOMBOL_BUILDER_V2)
    const b = new Lily.ButtonV2(sock)
    b.setBody(opsi.teks || 'Pilih salah satu:')
    if (opsi.judul) b.setTitle(opsi.judul)
    if (opsi.footer) b.setFooter(opsi.footer)
    for (const t of tombol) b.addButton(t.label, t.id)
    return b.send(jid)
}

/**
 * Kirim carousel native-flow via lilys-builder. Setiap kartu WAJIB
 * punya gambar (URL string atau Buffer — di-upload lewat socket).
 * TIDAK bisa quote pesan.
 * @param {object} sock - socket alberthost-baileys
 * @param {string} jid - tujuan
 * @param {object} opsi - { teks?, footer?, kartu: [{ gambar, judul?, teks?, footer?, tombol: [{ id, label }] }] }
 */
async function kirimCarouselBuilder(sock, jid, opsi) {
    const Lily = muatBuilder()
    const kartu = opsi?.kartu || []
    if (!Array.isArray(kartu) || kartu.length < 1) {
        throw new Error('kirimCarouselBuilder: kartu harus berisi minimal 1 kartu { gambar, judul, teks, tombol }')
    }
    const carousel = new Lily.Carousel(sock)
    if (opsi.teks) carousel.setBody(opsi.teks)
    if (opsi.footer) carousel.setFooter(opsi.footer)
    for (const k of kartu) {
        if (!k.gambar) throw new Error('kirimCarouselBuilder: setiap kartu wajib punya gambar (URL string atau Buffer)')
        if (!Array.isArray(k.tombol) || k.tombol.length < 1) {
            throw new Error('kirimCarouselBuilder: setiap kartu wajib punya minimal 1 tombol { id, label }')
        }
        const kb = new Lily.Button(sock)
        kb.setTitle(k.judul || '').setBody(k.teks || '')
        if (k.footer) kb.setFooter(k.footer)
        kb.setImage(k.gambar)
        for (const t of k.tombol) {
            if (!t.id || !t.label) throw new Error('kirimCarouselBuilder: setiap tombol kartu wajib punya id dan label')
            kb.addReply(t.label, t.id)
        }
        carousel.addCard(await kb.toCard())
    }
    return carousel.send(jid)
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
    kirimTombolBuilder,
    kirimTombolBuilderV2,
    kirimCarouselBuilder,
    MAKS_TOMBOL_BALASAN,
    MAKS_TOMBOL_BUILDER_V2
}
