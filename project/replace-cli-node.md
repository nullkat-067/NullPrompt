# Build `replace` — CLI editor baris-per-baris untuk Termux & Ubuntu VPS

Buat sebuah command-line tool bernama `replace` dengan Node.js (CommonJS, **tanpa dependency eksternal**, Node >= 16). Tool ini dipakai untuk menulis ulang isi sebuah file teks, baris per baris, langsung dari terminal — dengan tampilan yang enak dilihat, bukan sekadar REPL polos. Target lingkungan: Termux di Android dan Ubuntu VPS. Command harus bisa dipanggil dari folder mana pun.

Pemakaian:

```
replace <nama_file>
```

Contoh: `replace index.js`, `replace src/app.ts`, `replace /home/null/catatan.md`.

---

## Struktur file

```
replace/
├── package.json
├── README.md
├── bin/
│   └── replace.js        # shebang, entry point, hanya memanggil src/cli.js
└── src/
    ├── cli.js            # orkestrasi alur program
    ├── render.js         # banner, warna, gradient, komponen tampilan
    ├── editor.js         # raw-mode line editor (input per baris + config)
    └── fileops.js        # deteksi tipe, baca/tulis atomik, backup, validasi
```

`package.json`:

```json
{
  "name": "replace-cli",
  "version": "1.0.0",
  "description": "Line-by-line file rewriter for Termux and Ubuntu VPS",
  "bin": { "replace": "bin/replace.js" },
  "engines": { "node": ">=16" },
  "license": "MIT",
  "private": true
}
```

`bin/replace.js` diawali `#!/usr/bin/env node`, lalu `require('../src/cli.js').main(process.argv.slice(2));`. Node me-resolve symlink ke path asli, jadi `require` relatif tetap bekerja saat file dipanggil lewat symlink di `$PREFIX/bin` atau `/usr/local/bin` — pastikan struktur ini tidak dipecah.

---

## Instalasi (tuliskan persis di README)

**Termux**

```bash
pkg update && pkg install -y nodejs
mkdir -p ~/tools && cd ~/tools
# letakkan folder replace/ di sini, lalu:
chmod +x ~/tools/replace/bin/replace.js
ln -sf ~/tools/replace/bin/replace.js $PREFIX/bin/replace
which replace && replace --version
```

**Ubuntu VPS**

```bash
sudo apt update && sudo apt install -y nodejs
# disarankan Node 20+ via NodeSource bila versi apt terlalu tua
mkdir -p ~/tools && cd ~/tools
chmod +x ~/tools/replace/bin/replace.js
sudo ln -sf ~/tools/replace/bin/replace.js /usr/local/bin/replace
which replace && replace --version
```

Tanpa sudo: `ln -sf ~/tools/replace/bin/replace.js ~/.local/bin/replace` (pastikan `~/.local/bin` ada di PATH).

**Alternatif:** `cd ~/tools/replace && npm link` — memakai field `bin` di package.json.

README juga memuat: cara pakai, daftar key di editor, dan catatan bahwa `Ctrl+H` mengirim byte `0x08` sedangkan tombol Backspace mengirim `0x7F` (lihat bagian editor).

---

## Estetika

Kerjakan sendiri detailnya, tapi ikuti arah ini supaya konsisten.

Palet (truecolor 24-bit, dengan fallback 256 → 16 warna bila `COLORTERM` tidak mendukung, dan tanpa warna sama sekali bila `NO_COLOR` diset atau `process.stdout.isTTY` false):

- pink utama `#FF4FA3`, pink terang `#FF9ECB`, pink gelap `#B3206A`
- teks utama `#EDEDF2`, label/dim `#77778A`
- sukses `#57E8A3`, error `#FF6B6B`

Aturan tampilan:

- **Append-only.** Tidak pernah `console.clear()`, tidak pernah menimpa baris sebelumnya dengan cursor-up. Semua output tumbuh ke bawah. Satu-satunya penulisan ulang adalah baris input yang sedang aktif (`\r\x1b[K`).
- Banner `REPLACER` diberi gradient horizontal dari `#FF2E88` (kiri) ke `#FF9BC9` (kanan), per kolom karakter.
- Label (`Name:`, `Type:`, `Line:`) memakai dim, nilainya memakai teks utama; angka `Line:` memakai pink terang.
- Jarak antar blok: satu baris kosong. Tidak ada border kotak penuh — cukup satu garis pemisah tipis `─` berwarna dim pink (panjang = lebar terminal, dibatasi 36–60 kolom) di atas dan di bawah blok info.

Banner (3 baris) — embedding persis, lebar 47 kolom:

```
█▀▀▄ █▀▀▀ █▀▀▄ █     █▀▀█ █▀▀▀ █▀▀▀ █▀▀▄
█▄▄▀ █▀▀  █▄▄▀ █     █▄▄█ █    █▀▀  █▄▄▀
█  █ █▄▄▄ █    █▄▄▄▄ █  █ █▄▄▄ █▄▄▄ █  █
```

Jika `process.stdout.columns` (fallback 80 bila undefined) kurang dari 50, cetak versi ringkas satu baris `R E P L A C E R` dengan bold pink dan letter-spacing lebar, agar tidak wrap di layar HP.

---

## Alur runtime

### 1. Parsing argumen

- `replace -h` / `--help` → cetak ringkasan pemakaian bergaya, exit 0.
- `replace -v` / `--version` → cetak versi dari package.json, exit 0.
- Tanpa argumen → cetak pemakaian + contoh, exit 1.
- Lebih dari satu argumen → error `Too many arguments.` + pemakaian, exit 1.
- Argumen boleh berupa path relatif maupun absolut (mis. `src/app.js`); **Name** yang ditampilkan adalah `path.basename(...)`.

### 2. Baca file & tampilkan header

File harus sudah ada:

- tidak ada → `Error: file not found: <arg>` bergaya error, exit 1.
- path adalah direktori → `Error: <arg> is a directory.`, exit 1.
- tidak bisa dibaca (permission) → tampilkan pesan `err.message`, exit 1.
- berisi byte NUL (biner) → `Error: <arg> looks like a binary file. Refusing to edit.`, exit 1.

Lalu cetak, tanpa clear screen:

```
<blank>
<banner gradient>
<blank>
<garis pemisah>
Name: index.js
Type: javascript
Line: 42
<garis pemisah>
<blank>
Start replacing!        ← bold, pink terang #FF4FA3
<hint dim: "Ctrl+H finish · Ctrl+C cancel">
<blank>
```

`Type` hasil deteksi ekstensi (lihat tabel). `Line` = `countLines(text)` dengan definisi: `text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0)`.

### 3. Mode replace (multi-baris)

Baris input berikutnya memakai editor raw-mode dari `src/editor.js`. Prompt per baris:

```
 1.>
 2.>
10.>
```

Nomor rata kanan pada lebar minimum 2 kolom (melebar otomatis saat nomor >= 100), berwarna dim `#77778A`; `>` berwarna pink `#FF4FA3`; setelah `>` satu spasi, kursor di sana. Buffer dimulai kosong. Setiap Enter menambahkan baris ke array dan mencetak prompt bernomor berikutnya. Tidak ada batas jumlah baris.

`Ctrl+H` mengakhiri mode ini. Selama mode ini, baris yang sudah di-commit tidak boleh berubah lagi.

### 4. Konfigurasi nama

Setelah `Ctrl+H`, cetak satu baris kosong lalu:

```
Configuration
Name: index.js▏
```

`Configuration` bold pink. Baris `Name:` memakai editor satu baris dengan nilai awal = nama file saat ini, kursor di akhir, dapat diedit (Backspace menghapus karakter, termasuk menghapus seluruh teks lalu mengetik nama baru).

- Enter dengan isi sama (setelah trim) → simpan ke file yang sama.
- Enter dengan nama berbeda → tulis ke file baru **di direktori yang sama** dengan file asli, lalu hapus file asli (rename sesungguhnya). Cetak `Renamed: index.js → index.jsx` pada baris dim.
- Nama kosong → `Error: name cannot be empty.` lalu ulangi prompt konfigurasi.
- Nama mengandung `/`, `\`, `\0`, atau bernilai `.` / `..` → `Error: name must be a plain file name.` lalu ulangi prompt.
- File tujuan sudah ada dan berbeda dari file asli → tanya `Overwrite existing file? [y/N] ` (default N). N → kembali ke prompt konfigurasi; Y → lanjut.
- Nama baru tidak punya ekstensi → `Type` jatuh ke aturan default.

### 5. Simpan & ringkasan

- Jika array baris kosong (tidak ada satu pun baris diketik), tanya dulu: `No lines entered. Save empty file? [y/N]` — default N kembali ke mode replace? Tidak: default N membatalkan seluruh operasi dengan `Cancelled. Nothing written.` exit 1; Y menulis file kosong (0 byte).
- Konten = `lines.join('\n') + '\n'`.
- Backup: salin isi file lama ke `<nama_final>.bak` sebelum menimpa (abaikan kegagalan backup dengan warning dim, jangan gagalkan proses).
- Tulis atomik: tulis ke `<target>.tmp-<pid>` lalu `fs.renameSync` ke target. Pastikan file sementara dihapus bila terjadi error.
- Cetak:

```
<blank>
<garis pemisah>
Name: index.jsx
Type: javascript
Line: 12
<garis pemisah>
Saved ✓  (backup: index.jsx.bak)
```

Baris `Saved` memakai warna sukses, keterangan backup dim. Exit 0.

---

## Editor raw-mode (`src/editor.js`)

Ekspor dua fungsi:

```js
// mode multi-baris; resolve dengan array string saat Ctrl+H
editLines({ renderPrompt })  // renderPrompt(n, isActive) -> string ANSI

// satu baris dengan nilai awal; resolve dengan string saat Enter/Ctrl+H
editLine({ renderPrompt, initial })
```

Implementasi:

- `process.stdin.setRawMode(true)`, `resume()`, `setEncoding('utf8')`. Selalu kembalikan `setRawMode(false)`, `pause()`, dan tulis `\x1b[?25h` (show cursor) di semua jalur keluar: selesai normal, error, `Ctrl+C`, `SIGINT`, `SIGTERM`, `uncaughtException`.
- State: `buffer` (string) + `cursor` (indeks per code point). Render ulang seluruh baris setiap perubahan:

```js
out('\r\x1b[K' + prompt + buffer + (afterCursorWidth ? `\x1b[${afterCursorWidth}D` : ''));
```

Gunakan `strWidth()` (ASCII 1, combining/ZWJ 0, CJK/Hangul/emoji 2) untuk menghitung lebar, supaya Backspace dan pergerakan kursor tidak merusak tampilan saat user mengetik emoji atau aksara lebar.

- Penanganan key (byte tunggal):
  - `\r`, `\n` → commit baris (mode multi-baris: push buffer, buffer = '', lanjut prompt berikutnya; mode config: selesai). Tulis `\n` saja pada output — teks yang sudah tampil dibiarkan di layar.
  - `\x08` (Ctrl+H) → selesai. Di mode multi-baris ini mengakhiri sesi; di mode config setara Enter.
  - `\x7f` (DEL / tombol Backspace) → hapus karakter sebelum kursor. **Jangan** perlakukan `\x08` sebagai backspace.
  - `\x04` (Ctrl+D) → alias untuk selesai, agar tetap bisa keluar di terminal yang memetakan Backspace ke `0x08`.
  - `\x03` (Ctrl+C) → pulihkan terminal, cetak `\nCancelled. Nothing written.`, exit 130.
  - `\x15` (Ctrl+U) → kosongkan buffer.
  - `\t` → sisipkan dua spasi.
  - Escape sequence: `\x1b[D` / `\x1b[C` (kiri/kanan), `\x1b[H` / `\x1b[F` (home/end), `\x1b[3~` (delete). Abaikan escape lain dengan aman (jangan menyisipkan byte mentah ke buffer).
  - Teks yang di-paste dan mengandung `\n`/`\r` → pecah per baris, tiap baris di-commit berurutan.
  - Byte kontrol lain (< 0x20) diabaikan.

---

## Deteksi tipe file (`src/fileops.js`)

Ambil ekstensi lowercase tanpa titik. Peta:

| ekstensi | Type |
|---|---|
| js, mjs, cjs, jsx | javascript |
| ts, mts, cts, tsx | typescript |
| py | python |
| rb | ruby |
| go | go |
| rs | rust |
| java | java |
| kt | kotlin |
| c, h | c |
| cpp, cc, cxx, hpp | c++ |
| cs | c# |
| php | php |
| sh, bash, zsh | shell |
| json | json |
| yaml, yml | yaml |
| toml | toml |
| xml | xml |
| html, htm | html |
| css | css |
| scss, sass | scss |
| md, mdx | markdown |
| txt | text |
| sql | sql |
| lua | lua |
| swift | swift |
| vue | vue |
| svelte | svelte |
| env, ini, conf, cfg | config |
| (tanpa ekstensi) | text |
| lainnya | `<ekstensi> file` (mis. `log file`) |

---

## Kasus yang wajib aman

- File tidak ada, direktori, biner, permission ditolak → pesan error rapi + exit non-zero, tidak ada stack trace mentah yang bocor.
- Nama file baru ilegal atau kosong → prompt konfigurasi diulang, bukan crash.
- Ctrl+C kapan pun → terminal kembali normal (cursor terlihat, echo kembali), tidak ada file ditulis.
- Jalankan di terminal sempit (lebar 40) → banner fallback, tidak ada wrap yang merusak layout.
- `NO_COLOR=1 replace file.js` → seluruh output tanpa escape warna, tetap terbaca dan tetap berfungsi.
- Baris yang hanya berisi spasi tetap tersimpan apa adanya.
- Konten dengan tab, emoji, dan karakter non-ASCII ditulis persis seperti yang diketik.

---

## Verifikasi sebelum menyatakan selesai

Jalankan dan laporkan hasilnya:

1. `cd /tmp && replace --version && replace -h` → membuktikan command global berfungsi dari luar folder project.
2. `printf 'a\nb\nc\n' > /tmp/t.js && replace /tmp/t.js`; ketik 3 baris `one`, `two`, `three`, `Ctrl+H`, Enter pada Name → isi file harus `one\ntwo\nthree\n`, `Line: 3`.
3. Ulangi, pada Name tekan Backspace beberapa kali lalu ketik `t.tsx` → file lama hilang, file baru ada, `Type: typescript`, `Renamed:` tercetak, `t.tsx.bak` ada.
4. `replace file-yang-tidak-ada.js` → error rapi, `echo $?` = 1, cursor terminal normal.
5. `replace` tanpa argumen dan `replace a b` → pemakaian/error, exit 1.
6. Ketik baris berisi emoji `🚀 halo`, gerakkan kursor ke kiri dan Backspace → tampilan baris tetap benar.
7. `Ctrl+C` di tengah sesi → terminal normal, file tidak berubah.
8. Sempitkan terminal ke 40 kolom, jalankan lagi → banner ringkas, layout utuh.
9. `NO_COLOR=1 replace /tmp/t.js` → tanpa warna, alur tetap jalan.
10. Pastikan `~/.bashrc` tidak perlu diubah: `which replace` menunjuk symlink di PATH dan pemanggilan dari `~` berhasil.
