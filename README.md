# Albert Baileys Bot 🤖

Starter bot WhatsApp milik **Albert Purba**, pakai library **alberthost-baileys v1.0.5**
— library Baileys ASLI Albert sendiri (bukan fork orang lain).

Login pakai **pairing code** (bukan QR, bukan OTP SMS) — cocok untuk nomor yang
SIM-nya hilang tapi WhatsApp-nya masih login di HP.

## Isi proyek

| File | Isi |
| --- | --- |
| `settings.js` | **Semua pengaturan: nomor pairing, owner, nama bot, prefix** — ubah di sini |
| `index.js` | Bot utama: konek, pairing code, auto-reconnect, command |
| `lib/buttons.js` | Modul support tombol interaktif (reusable, lihat bawah) |
| `package.json` | Daftar paket + script `npm start` |
| `session/` | Sesi login (dibuat otomatis saat pertama pairing, jangan dihapus) |
| `node_modules/` | Library hasil `npm install` (ada kalau ikut di zip) |

## Command bawaan

Semua command diawali titik (`.`):

| Command | Fungsi |
| --- | --- |
| `.menu` | Daftar command |
| `.ping` | Cek bot masih hidup (balas kecepatan respon) |
| `.owner` | Info nomor owner (Albert Purba) |
| `.sticker` | Ubah gambar jadi stiker (kirim gambar + caption `.sticker`, atau reply gambar lalu ketik `.sticker`) |

## Install di HP (Termux)

> Tidak butuh PC — semua dari HP.

```bash
# 1) Install Termux dari Play Store / F-Droid, buka, lalu:
pkg update && pkg install nodejs libwebp ffmpeg -y

# 2) Masuk ke folder bot (sesuaikan lokasi ekstrak zip-nya):
cd ~/albertpurba-baileys

# 3) Install library (SKIP langkah ini kalau node_modules sudah ikut di zip):
npm install

# 4) Cek nomor pairing di settings.js (NOMOR_BOT) — sudah diisi nomor
#    WA Business kamu. Mau ganti nomor? Ubah satu baris itu saja.
#    Lalu jalankan bot (tidak perlu mengetik nomor lagi):
node index.js
```

## Cara pairing (login pertama)

Nomor pairing sudah di-set di `settings.js` (`NOMOR_BOT`) — jadi kamu
**tinggal menjalankan bot, lalu masukkan kode**. Tidak perlu mengetik nomor.

1. Jalankan bot: `node index.js`. Di terminal muncul **kode 8 digit**.
2. Di HP yang masih login nomor itu, buka WhatsApp:
   **Setelan / titik tiga > Perangkat Tertaut > Tautkan perangkat**,
   lalu **masukkan kode 8 digit** itu.
3. Kalau berhasil, terminal menampilkan `✅ AlbertBot terhubung`.
4. Sesi tersimpan di folder `session/`. Selama folder itu ada, bot **tidak
   minta kode lagi** — cukup jalankan `node index.js` tanpa nomor.

> Nomor hanya dipakai sekali untuk pairing awal. Jangan bagikan kode pairing
> ke siapa pun — kode itu sama seperti kunci login WhatsApp kamu.

## Menjalankan ulang setelah HP restart

```bash
cd ~/albertpurba-baileys
node index.js
```

(Tanpa nomor — sesi sudah tersimpan. Kalau folder `session/` terhapus,
pairing ulang cukup dengan `node index.js` lagi, nomor diambil dari
`settings.js`.)

## Menambah command baru

Buka `index.js`, cari fungsi `tanganiCommand`, tambahkan cabang baru:

```js
} else if (command === 'halo') {
    await sock.sendMessage(jid, { text: 'Halo juga!' }, { quoted: msg })
}
```

Lalu ketik `.halo` di WhatsApp — bot akan membalas. Variabel yang tersedia:
`sock` (koneksi), `jid` (chat tujuan), `msg` (pesan masuk), `args`
(kata-kata setelah command).

## Tombol interaktif — `lib/buttons.js`

Modul support reusable. **Bot inti tidak memakai tombol di command-nya** —
modul ini disediakan supaya kamu tinggal panggil helper-nya dari command
buatanmu sendiri.

Format yang dipakai (sudah diverifikasi di alberthost-baileys v1.0.5):
- **Reply buttons klasik** — maksimal 3 tombol.
- **List message** — banyak pilihan, dikelompokkan per seksi.
- Formatnya sama persis seperti di starter lilys-baileys sebelumnya — tidak
  ada yang berubah saat pindah library.
- **Baru 3 Des 2026 — lilys-builder** (`kirimTombolBuilder`,
  `kirimTombolBuilderV2`, `kirimCarouselBuilder`): pesan interaktif
  native-flow (`interactiveMessage`, tombol quick_reply + carousel) dari
  paket `lilys-builder` v1.0.0 (kode di dalamnya v4.7, dari FallEzz,
  pembuat lilys-baileys). Perhatian: API ASLI v4.7 beda dari README
  paketnya — README menulis `.text()/.button()/.row()` yang TIDAK ADA;
  yang benar `setBody/setTitle/setFooter`, `addReply(label, id)`,
  `addButton(label, id)`, `addCard(kartu)`. Helper builder TIDAK bisa
  quote pesan, dan gambar carousel di-upload lewat socket. Klik tombol
  builder dibaca dari `interactiveResponseMessage` (sudah dirutekan ke
  handler command yang sama), tapi **klik asli dari HP masih belum
  dites** — butuh pairing + kirim beneran. Satu lagi: begitu
  `lilys-builder` dimuat, paket itu membuka koneksi jaringan sendiri
  (kemungkinan cek update) dan menahan proses Node tetap hidup — wajar
  buat bot yang memang jalan terus, dan bot ini memuatnya secara malas
  (hanya saat helper builder dipanggil), jadi start bot tidak terpengaruh.

Contoh pemakaian (contoh saja, bukan command aktif):

```js
const { kirimTombolBalasan, kirimDaftar } = require('./lib/buttons')

// 1) Pesan bertombol (ID tombol = command yang dijalankan saat diklik)
await kirimTombolBalasan(sock, jid, {
    teks: 'Pilih salah satu:',
    footer: 'AlbertBot',
    tombol: [
        { id: '.ping', label: '🏓 Ping' },
        { id: '.owner', label: '👑 Owner' },
        { id: '.menu', label: '📋 Menu' }
    ]
}, msg)

// 2) List message
await kirimDaftar(sock, jid, {
    teks: 'Pilih paket panel:',
    tombolDaftar: 'Lihat Paket',
    judul: 'Paket Panel',
    footer: 'Albert Hostinger',
    sections: [
        {
            judul: 'Panel Umum',
            baris: [
                { id: 'panel-1gb', judul: 'Panel 1GB', deskripsi: 'Rp1.000' },
                { id: 'panel-2gb', judul: 'Panel 2GB', deskripsi: 'Rp2.000' }
            ]
        }
    ]
}, msg)
```

Klik tombol / pilihan list otomatis dirutekan ke handler command yang sama
(wiring sudah ada di `index.js` lewat `tanganiKlikTombol`) — ID yang diklik
diteruskan apa adanya, jadi tangani seperti teks command biasa. Klik tombol
builder (native-flow) juga dirutekan lewat jalur yang sama.

```js
const { kirimTombolBuilder, kirimCarouselBuilder } = require('./lib/buttons')

// 3) Tombol native-flow via lilys-builder (tidak bisa quote)
await kirimTombolBuilder(sock, jid, {
    teks: 'Pilih salah satu:',
    footer: 'AlbertBot',
    tombol: [
        { id: '.ping', label: 'Ping' },
        { id: '.owner', label: 'Owner' }
    ]
})

// 4) Carousel via lilys-builder (gambar = URL string atau Buffer)
await kirimCarouselBuilder(sock, jid, {
    teks: 'Katalog:',
    kartu: [
        { gambar: 'https://contoh.com/a.jpg', judul: 'Panel 1GB',
          teks: 'Rp1.000', tombol: [{ id: 'panel-1gb', label: 'Beli' }] }
    ]
})
```

## Helper gaya anitabaileys — `lib/anita.js`

Baru 3 Des 2026 (pilihan Albert: opsi 2). Meniru fitur anitabaileys
(library socket ESM berbasis Baileys 7.x), tapi **diimplementasi ulang
supaya jalan di socket alberthost-baileys** — bot TIDAK pindah socket
dan anitabaileys TIDAK di-install.

- `kirimMedia(sock, jid, media, opsi?, msg?)` — kirim gambar / video /
  audio / dokumen. Media bisa URL, path file lokal, atau Buffer; jenis
  ditebak dari ekstensi / isi file (atau isi `opsi.jenis`). Audio bisa
  jadi voice note (`ptt: true`).
- `kirimAlbum(sock, jid, item, opsi?, msg?)` — kirim album (gambar/video
  saja, maks 10 item). Library alberthost mendukung album secara native
  (`sendMessage` dengan `{ album }`).
- `kirimKontak(sock, jid, kontak, msg?)` — kirim kontak; nomor boleh
  `08xx` / `+62` / `62xx` (dinormalisasi ke `62xx` di vCard).
- `unduhMedia(sock, msg)` — unduh media pesan masuk, kembali Buffer.

Yang TIDAK ada di sini (butuh socket anita asli): LID -> nomor,
`getName`, mode public/self, `makeInMemoryStore`.

**Bagian 2 (3 Des 2026):** sisa fitur anita juga sudah diimplementasi
ulang di `lib/anita.js` + di-wire di `index.js`:
- `InMemoryStore` — simpan pesan/kontak/grup di memori (nempel di
  `sock.store`, maks 100 pesan terakhir per chat). Peta LID -> nomor
  terisi otomatis dari pesan masuk kalau WhatsApp menyertakan nomornya.
- `decodeJid(jid)` — normalisasi JID (buang sufiks perangkat).
- `dapatkanNama(store, sock, jid)` — nama kontak / judul grup / nomor.
- `lidKeNomor(store, lid)` / `resolvePN(sock, store, jid)` /
  `pickPN([jid, ...])` — LID -> nomor. Jujur: kalau nomornya tidak
  ada di pesan/store, hasilnya `null`, bukan tebakan.
- `kirimTeks(sock, jid, teks, msg?)` / `balas(sock, msg, teks)`.
- Mode `public` / `self` — atur di `settings.js` (`MODE`).
  `public` (default): bot membalas semua orang. `self`: bot hanya
  memproses perintah dari akun bot sendiri.

```js
const { InMemoryStore, dapatkanNama, resolvePN } = require('./lib/anita')

const nama = await dapatkanNama(sock.store, sock, jid)
const nomor = await resolvePN(sock, sock.store, '12345@lid')
```

```js
const { kirimMedia, kirimAlbum, kirimKontak, unduhMedia } = require('./lib/anita')

await kirimMedia(sock, jid, 'https://contoh.com/foto.jpg', { caption: 'Hai!' })
await kirimAlbum(sock, jid, [
    { media: 'https://contoh.com/a.jpg' },
    { media: 'https://contoh.com/b.jpg', caption: 'Foto 2' }
], { caption: 'Albumku' })
await kirimKontak(sock, jid, [{ nama: 'Albert Purba', nomor: '6281337667068' }])
const buf = await unduhMedia(sock, msg)
```

## Catatan penting

- Paket `jimp`, `fflate`, `form-data`, `file-type`, dan `https-proxy-agent`
  wajib ikut terpasang (sudah ada di `package.json`, jadi `npm install`
  memasangnya otomatis) — library alberthost-baileys membutuhkannya tapi
  tidak mendeklarasikannya, jadi tanpa itu bot gagal dimuat
  (`Cannot find module 'jimp'` / `'fflate'`).
- `https-proxy-agent` hanya aktif kalau env `HTTPS_PROXY`/`HTTP_PROXY` ada
  (di VM pengujian). Di HP (Termux) env itu tidak ada, jadi koneksi
  langsung seperti biasa.
- `libsignal` TIDAK perlu dipasang manual lagi (berbeda dengan starter lilys
  dulu) — alberthost-baileys mendeklarasikannya sendiri sebagai
  `npm:@noxzaid/libsignal-node` dan ikut terpasang otomatis.
- Kode pairing yang diminta bot adalah kode ACAK (seperti Baileys standar).
  Library ini punya kode tetap bawaan ("NOXLEYSS") kalau argumen ke-2
  `requestPairingCode` dikosongkan — bot ini sengaja mengisi `null` supaya
  kodenya acak, karena kode tetap itu mengandung huruf O dan L yang bukan
  karakter Crockford dan bisa gagal saat dimasukkan di HP.
- Stiker butuh converter gambar: `cwebp` (dari `pkg install libwebp`) atau
  `ffmpeg` (`pkg install ffmpeg`). Gambar WebP langsung dikirim tanpa konversi.
- Bot ini starter sederhana: jangan dipakai untuk spam / broadcast massal —
  nomor bisa kena blokir WhatsApp.
- Kalau koneksi putus, bot menyambung sendiri otomatis. Kalau muncul pesan
  sesi logout, hapus folder `session/` lalu pairing ulang.
