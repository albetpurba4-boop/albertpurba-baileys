/**
 * settings.js — SEMUA pengaturan bot ada di sini.
 * Ubah sekali di file ini, lalu jalankan bot cukup: node index.js
 * (tidak perlu mengetik nomor lagi — nomor pairing sudah di sini).
 */
module.exports = {
    // Nomor WhatsApp BOT (yang di-pairing). Format 62xxx tanpa +.
    // Default: nomor WA Business Albert (628853256202).
    // Ganti baris ini kalau bot mau pakai nomor lain.
    NOMOR_BOT: '628853256202',

    // Nomor owner (yang bisa perintah khusus / ditampilkan di .owner).
    OWNER_NUMBER: '6281337667068',

    // Nama bot yang tampil di menu & browser.
    BOT_NAME: 'AlbertBot',

    // Awalan command, contoh: .menu
    PREFIX: '.',

    // Folder penyimpan sesi login (jangan dihapus kalau tidak mau pairing ulang).
    SESSION_DIR: './session'
}
