/**
 * Albert Baileys Bot — starter bot WhatsApp pakai alberthost-baileys
 * (library Baileys ASLI Albert, v1.0.5)
 * ------------------------------------------------------------
 * Login pakai PAIRING CODE (bukan QR, bukan OTP SMS).
 * Cocok untuk nomor yang SIM-nya hilang tapi WA-nya masih login di HP.
 *
 * Nomor pairing sudah di-set di settings.js (NOMOR_BOT), jadi jalankan
 * bot cukup:
 *   node index.js
 * Kode 8 digit muncul di terminal, tinggal masukkan di HP.
 * (Mau pakai nomor lain? Ubah NOMOR_BOT di settings.js, atau override
 *  sekali jalan: node index.js 6281234567890.)
 *
 * Setelah kode 8 digit muncul, di HP yang masih login nomor itu:
 *   WhatsApp > Perangkat Tertaut > Tautkan perangkat > masukkan kode.
 * Sesi tersimpan di folder ./session, jadi bot tidak minta kode lagi
 * kecuali folder session dihapus.
 *
 * Tombol interaktif: lihat lib/buttons.js — modul support reusable
 * (reply buttons klasik + list message, format yang didukung
 * alberthost-baileys v1.0.5). Bot inti TIDAK memakai tombol di command-nya;
 * Albert tinggal panggil helper dari lib/buttons.js di command buatannya.
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const readline = require('readline')
const { execFile } = require('child_process')

const {
    makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    downloadMediaMessage
} = require('alberthost-baileys')

// Modul support tombol interaktif (lib/buttons.js) — dipakai untuk
// merutekan klik tombol ke handler command yang sama.
const { tanganiKlikTombol } = require('./lib/buttons')

// Modul helper gaya anitabaileys (lib/anita.js): store pesan/kontak/grup
// + guard mode public/self. Bot TIDAK pindah socket — semua fitur ini
// diimplementasi ulang di socket alberthost.
const { InMemoryStore, apakahBolehProses } = require('./lib/anita')

// Semua pengaturan ada di settings.js — ubah di sana, jangan di sini.
const settings = require('./settings')

// ---------- Pengaturan bot (dari settings.js) ----------
const OWNER_NUMBER = settings.OWNER_NUMBER // nomor owner, format 62xxx
const PREFIX = settings.PREFIX            // awalan command, contoh: .menu
const SESSION_DIR = settings.SESSION_DIR  // folder penyimpan sesi login
const BOT_NAME = settings.BOT_NAME
const NOMOR_BOT = settings.NOMOR_BOT     // nomor pairing, dari settings.js
// ---------------------------------------------------------

// Logger senyap supaya terminal di HP tidak penuh spam log library.
let logger
try {
    logger = require('pino')({ level: 'silent' })
} catch {
    logger = undefined
}

/** Normalisasi nomor ke format 62xxx (tanpa +, tanpa spasi). */
function normalisasiNomor(input) {
    let nomor = String(input || '').replace(/[^0-9]/g, '')
    if (nomor.startsWith('0')) nomor = '62' + nomor.slice(1) // 0813... -> 62813...
    if (!/^\d{9,15}$/.test(nomor)) return null
    return nomor
}

/**
 * Tentukan nomor pairing: argumen CLI (kalau ada) atau NOMOR_BOT
 * di settings.js. Kembalikan null kalau tidak ada nomor yang valid.
 */
function tentukanNomorPairing(argvNomor) {
    if (argvNomor) return normalisasiNomor(argvNomor)
    return normalisasiNomor(NOMOR_BOT)
}

/** Ambil teks dari sebuah pesan (teks biasa / caption gambar & video). */
function ambilTeks(pesan) {
    const m = pesan.message || {}
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    )
}

/** Cek apakah buffer adalah file WebP (magic bytes RIFF....WEBP). */
function apakahWebp(buffer) {
    return (
        buffer.length > 12 &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP'
    )
}

/** Jalankan satu perintah CLI, kembalikan promise (resolve true/false). */
function jalankanPerintah(cmd, args) {
    return new Promise((resolve) => {
        execFile(cmd, args, { timeout: 30000 }, (err) => resolve(!err))
    })
}

/**
 * Ubah gambar (JPG/PNG) menjadi stiker WebP.
 * Pakai cwebp (dari paket libwebp) dulu, kalau tidak ada pakai ffmpeg.
 * Kembalikan Buffer WebP, atau null kalau tidak ada converter yang tersedia.
 */
async function gambarKeStiker(bufferGambar) {
    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'albert-stiker-'))
    const masuk = path.join(tmpDir, 'masuk.jpg')
    const keluar = path.join(tmpDir, 'keluar.webp')
    try {
        await fs.promises.writeFile(masuk, bufferGambar)

        // 1) cwebp (Termux: pkg install libwebp)
        if (await jalankanPerintah('cwebp', ['-q', '80', masuk, '-o', keluar])) {
            return await fs.promises.readFile(keluar)
        }
        // 2) ffmpeg (Termux: pkg install ffmpeg)
        if (await jalankanPerintah('ffmpeg', [
            '-y', '-i', masuk,
            '-vf', "scale='min(512,iw)':-2",
            '-vcodec', 'libwebp', '-q:v', '75', keluar
        ])) {
            return await fs.promises.readFile(keluar)
        }
        return null
    } finally {
        // Bersihkan file sementara, jangan sampai menumpuk di HP.
        await fs.promises.rm(tmpDir, { recursive: true, force: true })
    }
}

/** Teks menu bot. */
function teksMenu() {
    return `Halo! Saya *${BOT_NAME}* 🤖
Bot WhatsApp milik Albert Purba.

*Daftar command:*
${PREFIX}menu — tampilkan menu ini
${PREFIX}ping — cek bot masih hidup
${PREFIX}owner — info nomor owner
${PREFIX}sticker — ubah gambar jadi stiker
  (kirim gambar dengan caption ${PREFIX}sticker,
   atau reply gambar lalu ketik ${PREFIX}sticker)`
}

/** Jalankan satu command dari pesan yang masuk. */
async function tanganiCommand(sock, msg, teks) {
    const jid = msg.key.remoteJid
    const pengirim = msg.key.participant || jid
    const args = teks.slice(PREFIX.length).trim().split(/\s+/)
    const command = (args.shift() || '').toLowerCase()

    if (command === 'menu') {
        await sock.sendMessage(jid, { text: teksMenu() }, { quoted: msg })
    } else if (command === 'ping') {
        // Selisih waktu pesan diterima vs waktu pesan dibuat.
        const detikPesan = Number(msg.messageTimestamp || Date.now() / 1000)
        const ms = Math.max(0, Date.now() - detikPesan * 1000)
        await sock.sendMessage(jid, { text: `Pong! 🏓\nKecepatan respon: ${ms} ms` }, { quoted: msg })
    } else if (command === 'owner') {
        await sock.sendMessage(
            jid,
            { text: `Owner bot ini: Albert Purba\nWA: https://wa.me/${OWNER_NUMBER}` },
            { quoted: msg }
        )
    } else if (command === 'sticker') {
        await buatStiker(sock, msg, jid)
    }
    // Command lain yang tidak dikenal: diam saja (tidak membalas).
}

/** Command .sticker: gambar (yang dikirim / di-reply) diubah jadi stiker. */
async function buatStiker(sock, msg, jid) {
    try {
        const isi = msg.message || {}
        const quoted = isi.extendedTextMessage?.contextInfo?.quotedMessage

        // Target gambar: gambar yang dikirim bareng caption, atau gambar yang di-reply.
        let target = null
        if (isi.imageMessage) {
            target = msg
        } else if (quoted?.imageMessage) {
            target = { key: msg.key, message: quoted }
        }

        if (!target) {
            await sock.sendMessage(
                jid,
                { text: `Kirim gambar dengan caption *${PREFIX}sticker*, atau reply sebuah gambar lalu ketik *${PREFIX}sticker*.` },
                { quoted: msg }
            )
            return
        }

        await sock.sendMessage(jid, { text: 'Bentar, lagi dibuatin stikernya... ⏳' }, { quoted: msg })

        // Unduh gambarnya dari WhatsApp.
        const bufferGambar = await downloadMediaMessage(target, 'buffer', {}, {
            logger,
            reuploadRequest: sock.updateMediaMessage
        })

        let stiker
        if (apakahWebp(bufferGambar)) {
            stiker = bufferGambar // sudah WebP, langsung kirim
        } else {
            stiker = await gambarKeStiker(bufferGambar)
        }

        if (!stiker) {
            await sock.sendMessage(
                jid,
                { text: 'Gagal mengubah gambar jadi stiker: converter tidak ditemukan.\nDi Termux, jalankan dulu: pkg install libwebp\nLalu jalankan ulang botnya.' },
                { quoted: msg }
            )
            return
        }

        await sock.sendMessage(jid, { sticker: stiker }, { quoted: msg })
    } catch (err) {
        console.error('Gagal membuat stiker:', err.message)
        await sock.sendMessage(jid, { text: 'Maaf, stikernya gagal dibuat. Coba gambar lain.' }, { quoted: msg }).catch(() => {})
    }
}

/** Minta nomor lewat pertanyaan di terminal (hanya kalau terminal interaktif). */
function tanyaNomor() {
    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
        rl.question('Masukkan nomor WhatsApp untuk pairing (format 62xxx, contoh 6281234567890): ', (jawaban) => {
            rl.close()
            resolve(jawaban.trim())
        })
    })
}

/** Petunjuk pemakaian, ditampilkan kalau nomor belum ada. */
function tampilkanPetunjuk() {
    console.log(`
${BOT_NAME} — starter bot WhatsApp (alberthost-baileys)

Nomor pairing sudah di-set di settings.js (NOMOR_BOT: ${NOMOR_BOT || '(kosong)'}).
Cara pakai:
  node index.js

Setelah kode 8 digit muncul, masukkan di HP yang masih login nomor itu:
  WhatsApp > Perangkat Tertaut > Tautkan perangkat > masukkan kode.

Mau ganti nomor? Ubah NOMOR_BOT di settings.js, lalu jalankan ulang.
Sesi tersimpan di folder ./session — jangan hapus folder itu
kalau tidak mau pairing ulang.
`)
}

/** Fungsi utama: konek ke WhatsApp, pairing kalau belum login. */
async function mulaiBot(nomorPairing) {
    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR)

    // Di VM pengujian, WebSocket Baileys hanya bisa lewat egress proxy
    // (env HTTPS_PROXY). Di HP (Termux) env ini tidak ada, jadi koneksi
    // langsung seperti biasa — tidak ada efek di HP.
    let agent
    const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY
    if (proxyUrl) {
        try {
            agent = new (require('https-proxy-agent').HttpsProxyAgent)(proxyUrl)
        } catch {
            agent = undefined // gagal load, pakai koneksi langsung
        }
    }

    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: false, // kita pakai pairing code, bukan QR
        browser: [BOT_NAME, 'Chrome', '1.0.0'],
        syncFullHistory: false,
        ...(agent ? { agent } : {}),
        ...(logger ? { logger } : {})
    })

    // Store pesan/kontak/grup di memori (gaya anitabaileys
    // makeInMemoryStore) — nempel di sock.store, dipakai command
    // yang butuh riwayat pesan / nama kontak. Tidak mengubah perilaku
    // bot, hanya mendengarkan event socket.
    sock.store = new InMemoryStore().bind(sock)

    // Simpan sesi setiap kali ada perubahan (supaya tidak pairing ulang).
    sock.ev.on('creds.update', saveCreds)

    // Kalau belum pernah login, minta pairing code (dengan retry —
    // kadang gagal kalau WebSocket belum terbuka saat pertama dipanggil).
    // PENTING: argumen ke-2 diisi null supaya library membuat kode ACAK
    // (seperti Baileys standar). Kalau dikosongkan, library ini memakai
    // kode tetap "NOXLEYSS" (mengandung huruf O dan L yang bukan karakter
    // Crockford, bisa gagal saat dimasukkan di HP).
    if (!state.creds.registered && nomorPairing) {
        try {
            let kode = null
            for (let percobaan = 1; percobaan <= 5 && !kode; percobaan++) {
                try {
                    kode = await sock.requestPairingCode(nomorPairing, null)
                } catch (err) {
                    if (percobaan === 5) throw err
                    console.log(`Gagal meminta kode pairing (percobaan ${percobaan}/5), coba lagi 3 detik...`)
                    await new Promise((r) => setTimeout(r, 3000))
                }
            }
            console.log('\n========================================')
            console.log('  KODE PAIRING (8 digit):', kode)
            console.log('  Nomor:', nomorPairing)
            console.log('  Di HP: WhatsApp > Perangkat Tertaut')
            console.log('         > Tautkan perangkat > masukkan kode')
            console.log('========================================\n')
        } catch (err) {
            console.error('Gagal meminta kode pairing:', err.message)
            console.error('Periksa NOMOR_BOT di settings.js, lalu jalankan ulang: node index.js')
            process.exit(1)
        }
    }

    // Pantau status koneksi (putus -> sambung lagi otomatis).
    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update
        if (connection === 'open') {
            console.log(`✅ ${BOT_NAME} terhubung sebagai ${sock.user?.id || ''}`)
            console.log(`Ketik ${PREFIX}menu di chat mana saja untuk melihat command.`)
        }
        if (connection === 'close') {
            const alasan = lastDisconnect?.error?.output?.statusCode
            if (alasan === DisconnectReason.loggedOut) {
                console.log('❌ Sesi logout (mungkin perangkat dihapus dari HP).')
                console.log('Hapus folder ./session lalu pairing ulang: node index.js')
                process.exit(0)
            }
            console.log('⚠️ Koneksi putus, menyambung lagi dalam 3 detik...')
            setTimeout(() => mulaiBot(null), 3000) // reconnect, nomor tak perlu lagi
        }
    })

    // Terima pesan masuk.
    sock.ev.on('messages.upsert', async ({ messages }) => {
        for (const msg of messages) {
            try {
                if (!msg.message) continue
                if (msg.key.remoteJid === 'status@broadcast') continue // abaikan status WA
                // Mode public/self (settings.MODE, lihat lib/anita.js):
                // public = proses semua kecuali pesan sendiri (perilaku
                // bot selama ini); self = hanya pesan dari akun bot sendiri.
                if (!apakahBolehProses(settings.MODE, msg)) continue
                // 1) Klik tombol: dirutekan ke handler command yang sama
                //    (lihat lib/buttons.js). ID tombol = teks command-nya.
                if (await tanganiKlikTombol(sock, msg, (teksTombol) => tanganiCommand(sock, msg, teksTombol))) {
                    continue
                }
                // 2) Pesan teks biasa dengan awalan command.
                const teks = ambilTeks(msg)
                if (!teks.startsWith(PREFIX)) continue
                await tanganiCommand(sock, msg, teks)
            } catch (err) {
                console.error('Gagal memproses pesan:', err.message)
            }
        }
    })
}

/** Titik masuk program. */
async function main() {
    const { state } = await useMultiFileAuthState(SESSION_DIR)
    const sudahLogin = !!state.creds.registered

    // Nomor pairing: dari settings.js (NOMOR_BOT),
    // bisa di-override sekali jalan dengan argumen CLI.
    let nomor = tentukanNomorPairing(process.argv[2])

    if (!sudahLogin && !nomor) {
        if (process.argv[2]) {
            console.log('Nomor tidak valid: "' + process.argv[2] + '". Harus format 62xxx, contoh: 6281234567890.')
            console.log('Periksa NOMOR_BOT di settings.js, lalu jalankan ulang: node index.js')
            process.exit(1)
        }
        if (process.stdin.isTTY) {
            // settings.js kosong + terminal interaktif (Termux): tanya nomornya.
            nomor = normalisasiNomor(await tanyaNomor())
            if (!nomor) {
                console.log('Nomor tidak valid. Harus format 62xxx, contoh: 6281234567890.')
                process.exit(1)
            }
        } else {
            // Bukan terminal interaktif (mis. dites tanpa input): tampilkan petunjuk, keluar rapi.
            tampilkanPetunjuk()
            process.exit(0)
        }
    }

    await mulaiBot(nomor)
}

if (require.main === module) {
    main().catch((err) => {
        console.error('Bot berhenti karena error:', err.message)
        process.exit(1)
    })
}

// Export helper supaya bisa dites tanpa menjalankan bot.
module.exports = {
    ambilTeks,
    normalisasiNomor,
    tentukanNomorPairing,
    apakahWebp,
    teksMenu
}
