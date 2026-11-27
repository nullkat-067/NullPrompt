# Tujuan
Bangun website portofolio developer satu halaman (single-page) yang sederhana dan profesional dengan desain dark mode. Tujuannya adalah menampilkan profil, keahlian, dan proyek seseorang secara menarik, mudah dinavigasi, dan responsif di semua ukuran layar.

# Teknologi
Gunakan vanilla HTML, CSS, dan JavaScript. Tanpa framework, tanpa build step, tanpa dependensi eksternal yang rumit. Ini harus bisa langsung dibuka di browser dan di-host di GitHub Pages, Netlify, atau server statis apa pun.

# Struktur File
```
/
├── index.html      # Struktur dan konten
├── styles.css      # Semua styling, termasuk desain dark mode
└── script.js       # Interaksi sederhana (menu mobile, smooth scroll, animasi)
```

# Desain & Gaya (Dark Mode)
- **Palet Warna:**
  - Background utama: `#0f172a` (slate-900)
  - Background kartu/section: `#1e293b` (slate-800)
  - Teks utama: `#e2e8f0` (slate-200)
  - Teks sekunder/muted: `#94a3b8` (slate-400)
  - Warna aksen: `#22d3ee` (cyan-400) untuk link, tombol, dan highlight
  - Border halus: `#334155` (slate-700)
- **Tipografi:** Gunakan font sistem atau Google Font `Inter` untuk teks utama dan `JetBrains Mono` untuk elemen kode/aksen (misal nama, logo, atau label). Ukuran heading mengikuti hierarki: H1 3rem, H2 2rem, H3 1.5rem, body 1rem. Line-height 1.6.
- **Spacing:** Gunakan basis 8px (8, 16, 24, 32, 48, 64, 96px) untuk margin dan padding.
- **Motion:** Transisi halus 0.2s ease-out untuk hover pada link dan tombol. Animasi fade-in-up (opacity 0, translateY(20px) -> opacity 1, translateY(0)) saat elemen masuk viewport menggunakan Intersection Observer.

# Struktur & Konten (Ganti dengan data asli)
Buat konten contoh yang realistis (nama: "Raka", role: "Frontend Developer") agar terlihat hidup, dengan instruksi jelas bahwa ini contoh dan harus diganti oleh user.

1. **Navbar (Sticky):** Logo di kiri (nama "Raka" dengan warna aksen). Menu di kanan: Beranda, Tentang, Keahlian, Proyek, Kontak. Di mobile, ubah menjadi ikon hamburger yang membuka menu dropdown.
2. **Hero Section:** Judul besar "Halo, saya Raka 👋", sub-judul "Frontend Developer yang fokus pada antarmuka bersih dan pengalaman pengguna yang baik", tombol CTA "Lihat Proyek" (aksen) dan "Hubungi Saya" (outline).
3. **Tentang (About):** Paragraf singkat tentang diri sendiri. Bisa disertai beberapa kartu kecil berisi statistik (misal: 5+ Tahun Pengalaman, 20+ Proyek Selesai).
4. **Keahlian (Skills):** Daftar teknologi yang dikuasai dalam bentuk kartu atau badge (misal: HTML, CSS, JavaScript, React, Node.js, Git, PHP, Java).
5. **Proyek (Projects):** Grid kartu proyek (2 atau 3 kolom di desktop, 1 kolom di mobile). Setiap kartu berisi judul proyek, deskripsi singkat, dan link ke repositori/live demo. Buat 3-4 contoh proyek (misal: "Task Manager App", "Landing Page", "Weather Dashboard").
6. **Kontak (Contact):** Informasi kontak (email, GitHub, LinkedIn) dan tombol "Kirim Email".
7. **Footer:** Copyright sederhana.

# Perilaku & Responsivitas
- **Responsif:** Gunakan CSS Grid/Flexbox. Breakpoint utama di 768px (tablet) dan 480px (mobile). Pastikan tidak ada horizontal scroll.
- **Menu Mobile:** Tombol hamburger muncul di layar < 768px. Klik untuk membuka/menutup menu. Menu tertutup secara default.
- **Smooth Scroll:** Semua link navbar melakukan smooth scroll ke section yang dituju. Tambahkan `scroll-behavior: smooth` di CSS atau gunakan JS.
- **Active Nav Link:** Saat scrolling, link navbar yang sesuai dengan section yang sedang dilihat harus di-highlight dengan warna aksen. Gunakan Intersection Observer.
- **Hover State:** Link dan tombol berubah warna aksen lebih terang atau memberikan efek lift (translateY(-2px)) saat di-hover.

# Verifikasi (Cek Sebelum Selesai)
Sebelum menganggap selesai, implementer harus:
1. Buka `index.html` langsung di browser. Pastikan tampil dengan benar tanpa error di console.
2. Uji semua breakpoint: Desktop (>1024px), tablet (768px), dan mobile (<480px). Pastikan menu mobile berfungsi, tidak ada elemen yang tumpang tindih, dan tidak ada horizontal scroll.
3. Klik semua link navbar. Pastikan smooth scroll berjalan dan section tujuan tepat di bawah navbar.
4. Scroll halaman. Pastikan animasi fade-in-up muncul saat elemen masuk viewport dan active nav link berubah sesuai section yang dilihat.
5. Ganti semua konten contoh dengan data asli user sebelum diserahkan.
