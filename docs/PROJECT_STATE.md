# Kondisi Aktual Proyek (`PROJECT_STATE`)

Referensi hidup kondisi kode aktual **Sistem Keuangan Masjid Al-Hidayah** untuk onboarding cepat sesi coding agent. Dibaca bersama `AGENTS.md`.

---

## 1. Arsitektur & Deployment Aktual

### Struktur Monorepo Lokal (npm workspaces)
- **Runtime**: Node.js `>=24.0.0`, npm `>=10.0.0` (`package.json` root mengelola workspace `frontend` dan `backend`).
- **Frontend (`frontend/`)**: React `19.3.1`, Vite `8.3.6`, Tailwind CSS `4.3.4` (`@tailwindcss/vite`), React Router `8.5.1`, `lucide-react`, `html-to-image`, `jspdf`, `jszip`, `oxlint`.
  - Sumber data dikontrol `VITE_DATA_SOURCE` (`mock` default saat dev, `api` default saat `PROD`), base URL default `/api` (Vite dev server port `5173` mem-proxy `/api` → `http://127.0.0.1:3000`).
  - Seluruh akses data lewat `frontend/src/services/`; 0 kontrol form native (`CustomSelect`, `CustomDatePicker`, `CustomTimePicker`, `OperatingHoursPicker`).
- **Backend (`backend/`)**: Express `5.3.0`, `mysql2/promise` `3.26.0`, `bcryptjs` `3.0.3`, ESM (`"type": "module"`).
  - Arsitektur berlapis: `routes/` → `controllers/` → `services/` → `repositories/` + `middlewares/` + `config/` + `utils/`.
  - Pool MariaDB (`src/config/database.js`) menyetel `SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci` dan `SET time_zone = '+00:00'` pada tiap koneksi; default `connectionLimit: 6`, `dateStrings: true`, `multipleStatements: false`.
  - Autentikasi admin via cookie `HttpOnly` (`ADMIN_AUTH_REQUIRED` wajib aktif di `production`, `AUTH_SECRET` min 32 karakter, TTL default 8 jam dengan pagar keras `<= 24 jam`); respons JSON `POST /api/admin/auth/login` hanya mengembalikan `{ expiresAt, user }` tanpa `token`; akses laporan publik memakai sandi bersama + cookie sesi `HttpOnly`.

### Topologi Produksi cPanel
- **Frontend statis**: hasil `npm run build` (`frontend/dist/`) disalin ke `~/public_html/`.
- **Backend mandiri**: direktori `backend/` ditempatkan di `~/api-masjid/` pada Node.js `24.22.1` (cPanel Node.js App / Passenger).
  - Entrypoint Passenger menggunakan CommonJS `backend/app.cjs`, yang memuat `.env` via `process.loadEnvFile()` lalu melakukan dynamic `import('./src/server.js')`.
  - Base path API default `/api`, `trust proxy` default `1` saat `NODE_ENV=production`.
- **Database produksi**: MariaDB `10.11`, nama database `masjidal_keu` (menggantikan PostgreSQL sepenuhnya).

---

## 2. Peta Route Frontend Aktual

Sumber: `frontend/src/App.jsx` dan `frontend/src/utils/adminNavigation.js`.

### Route Publik
| Path | Layout | Halaman Utama (`frontend/src/pages/`) |
| :--- | :--- | :--- |
| `/` | `PublicLayout` | `HomePage.jsx` |
| `/agenda` | `PublicLayout` | `AgendaPage.jsx` |
| `/profil` | `PublicLayout` | `ProfilePage.jsx` |
| `/kontak` | `PublicLayout` | `ContactPage.jsx` |
| `/konfirmasi-infaq` | `PublicLayout` | `InfaqConfirmationPage.jsx` |
| `/*` | `PublicLayout` | `NotFoundPage.jsx` |
| `/laporan-keuangan` | Mandiri (gerbang kode akses) | `FinancialReportPage.jsx` |

### Route Admin
| Path | Grup Menu / Catatan | Halaman Utama (`frontend/src/pages/`) |
| :--- | :--- | :--- |
| `/admin/login` | Tanpa `AdminLayout` | `AdminLoginPage.jsx` |
| `/admin/dashboard` | Keuangan | `AdminDashboardPage.jsx` |
| `/admin/laporan` | Keuangan | `AdminFinanceReportPage.jsx` |
| `/admin/laporan/unduh` | Sub-route Laporan | `AdminReportDownloadPage.jsx` |
| `/admin/laporan/unduh/pratinjau` | Sub-route Laporan (`preview`) | `AdminReportDownloadPage.jsx` |
| `/admin/laporan/transaksi/:id` | Detail Transaksi | `AdminTransactionPage.jsx` |
| `/admin/laporan/transaksi/:id/edit` | Ubah Transaksi (`edit`) | `AdminTransactionPage.jsx` |
| `/admin/kelola-dana` | Keuangan (label: `Kelola Transaksi`; pemasukan, pengeluaran, transfer) | `AdminFundsPage.jsx` |
| `/admin/kelola-dana/transfer/:id` | Detail Transfer Dana (info perpindahan saldo + aksi hapus) | `AdminTransferDetailPage.jsx` |
| `/admin/kategori-dana` | Keuangan | `AdminCategoriesPage.jsx` |
| `/admin/kwitansi` | Keuangan | `AdminReceiptPage.jsx` |
| `/admin/konfirmasi-infaq` | Keuangan (badge `pendingInfaqCount`) | `AdminInfaqConfirmationPage.jsx` |
| `/admin/activity-log` | Keuangan (`Riwayat Aktivitas`) | `AdminActivityLogPage.jsx` |
| `/admin/profil-masjid` | Konten Website | `AdminProfilePage.jsx` |
| `/admin/konten-profil` | Konten Website (misi, program, sejarah, pengurus) | `AdminProfileContentPage.jsx` |
| `/admin/agenda` | Konten Website | `AdminAgendaPage.jsx` |
| `/admin/kontak-pengaturan` | Konten Website | `AdminWebsiteSettingsPage.jsx` |
| `/admin/donasi` | Konten Website (label menu: `Infaq`) | `AdminDonationPage.jsx` |
| `/admin/kelola-akun` | Pengaturan (**Super Admin only**) | `AdminAccountsPage.jsx` |
| `/admin/kode-akses-laporan` | Pengaturan | `AdminReportAccessPage.jsx` |

---

## 3. Peta Endpoint Backend Aktual

Base path default: `/api` (`backend/src/app.js`, `routes/healthRoutes.js`, `publicRoutes.js`, `adminRoutes.js`).

### Health & Publik
| Method | Path | Auth / Batasan |
| :--- | :--- | :--- |
| `GET` | `/api/health`, `/api/health/db` | Publik (`/api/health/db` hanya mengembalikan `{ status: 'ok' }` saat `NODE_ENV=production`) |
| `GET` | `/api/public/content`, `/api/public/agenda` | Publik |
| `GET` | `/api/public/files/:target/:hash` | Publik (`target`: `masjid-photo`, `logo`, `qris`) |
| `POST` | `/api/public/report/check-password` | Publik + `passwordRateLimiter`; set cookie sesi laporan |
| `GET` | `/api/public/finance/report` | Sesi kode akses laporan (cookie/token) |
| `POST` | `/api/public/infaq-confirmations` | Publik + `infaqRateLimiter` (default 8 req / 5 menit) |

### Autentikasi & Panel Admin
| Method | Path | Auth / Role |
| :--- | :--- | :--- |
| `POST` | `/api/admin/auth/login` | Publik + `loginRateLimiter` + *account lockout* per-email (5 gagal → 15 menit `429`); set cookie `HttpOnly` (tanpa `token` di body JSON) |
| `POST` | `/api/admin/auth/logout` | Publik (revokasi `jti` di memori + hapus cookie sesi) |
| `GET` | `/api/admin/auth/me` | `requireAdminAuth` (selalu wajib token valid) |
| `GET` | `/api/admin/dashboard` | Admin / Super Admin |
| `GET` `POST` `PUT` `DELETE` | `/api/admin/categories`, `/api/admin/categories/:id` | Admin / Super Admin |
| `GET` | `/api/admin/finance/report` | Admin / Super Admin |
| `GET` `POST` `PUT` `DELETE` | `/api/admin/transactions`, `/api/admin/transactions/:id` | Admin / Super Admin |
| `GET` `POST` `DELETE` | `/api/admin/transfers`, `/api/admin/transfers/:id` | Admin / Super Admin |
| `GET` `POST` `PUT` | `/api/admin/receipts`, `/api/admin/receipts/:id` | Admin / Super Admin |
| `POST` | `/api/admin/receipts/:id/cancel` | Admin / Super Admin |
| `GET` | `/api/admin/infaq-confirmations` | Admin / Super Admin |
| `POST` | `/api/admin/infaq-confirmations/:id/verify` | Admin / Super Admin |
| `POST` | `/api/admin/infaq-confirmations/:id/mark-unverified` | Admin / Super Admin |
| `GET` `PUT` | `/api/admin/profile`, `/api/admin/donation-settings`, `/api/admin/website-settings` | Admin / Super Admin |
| `PUT` `DELETE` | `/api/admin/files/:target` | Admin / Super Admin (body biner PNG/JPEG/WebP, maks 5 MB) |
| `GET` `POST` `PUT` `DELETE` | `/api/admin/profile-content`, `.../:section`, `.../:section/:id` | Admin / Super Admin (`missions`, `programs`, `history`, `officers`) |
| `GET` `POST` `PUT` `DELETE` | `/api/admin/agenda`, `/api/admin/agenda/:id` | Admin / Super Admin |
| `GET` `PUT` | `/api/admin/report-access` | Admin / Super Admin |
| `GET` | `/api/admin/activity-logs` | Admin / Super Admin |
| `GET` `POST` `PUT` `PATCH` `DELETE` | `/api/admin/accounts`, `.../:id`, `.../:id/status` | **Super Admin only** (`403` untuk Admin biasa) |

---

## 4. Ringkasan Fitur Inti Aktif

- **Kwitansi Mandiri Pemasukan/Pengeluaran + Pencarian Cepat + PNG <100 KB (Desain Lanskap Mitra)**:
  - `t_kwitansi.jenis` mendukung `pemasukan` dan `pengeluaran`; `transaksi_id` nullable (kwitansi mandiri tidak menulis ke `t_transaksi`).
  - Status batal ditentukan murni dari `dibatalkan_at IS NOT NULL`; penomoran serial diamankan dengan `GET_LOCK('t_kwitansi.no_kwitansi')`.
  - Kartu kwitansi (`ReceiptDocument.jsx`/`.css`) berformat lanskap **`1200 × 410 px`** (rasio ~2.93:1, sudut persegi tajam) dengan emblem hijau khusus latar terang `frontend/public/assets/masjid-emblem-green.png` + wordmark HTML `MASJID` / `AL-HIDAYAH` `#006B00` (tidak ditimpa `profile.logoPath` putih milik Navbar), backdrop gelombang SVG tipis, panel strip vertikal kanan `#006B00` bertuliskan `KWITANSI`, kotak nominal lime `#D2F83C`, badge jenis oranye (`KWITANSI PEMASUKAN`) / merah (`KWITANSI PENGELUARAN`) berbayangan blok hijau, serta 3 kolom info & metadata + footer `masjidalhidayahsorolaten.my.id`.
  - Halaman `/admin/kwitansi` langsung menampilkan header (`+ Buat Kwitansi`) dan `Riwayat Kwitansi` (pencarian cepat debounce `150ms` via `frontend/src/utils/receiptSearch.js`, tanpa pratinjau draf kosong permanen); klik ikon mata, deep-link `?receipt=<id>`, atau selesai menyimpan kwitansi baru membuka modal `ReceiptPreviewDialog` (skala responsif + scroll/zoom halus di HP, aksi `Unduh PNG`, `Bagikan` bila Web Share API didukung, dan `Tutup`). Mode `mock` menampilkan riwayat & pratinjau lokal sementara.
  - Ekspor PNG (`adminReceiptExportService.js`, `exportReceiptDocument.js`, `pngCompressor.js`) dipakai bersama oleh `/admin/kwitansi` dan `/admin/konfirmasi-infaq`, melewati `clipCanvasRoundedRect` saat `radius <= 0`, melukis emblem via Canvas 2D composite, dan mengkuantisasi RGB adaptif agar ukuran file `< 100 KB`.
- **Persistensi Warna Kategori Dana (`m_kategori_dana.warna`)**:
  - Kolom `m_kategori_dana.warna` (`VARCHAR(20) NULL`) menyimpan salah satu dari 9 preset warna valid (`red`, `orange`, `gold`, `yellow`, `lime`, `green`, `blue`, `teal`, `purple`) melalui `POST`/`PUT /api/admin/categories` (dengan validasi allowlist dan fallback aman ke `resolveCategoryColor` bila `NULL`/kosong atau bertemu skema lama tanpa kolom `warna`; `PUT` tanpa `color` tidak menimpa warna tersimpan).
  - Query `GET /api/admin/dashboard`, `GET /api/admin/categories`, `GET /api/admin/finance/report` (termasuk `monthlyRecap`), dan `GET /api/public/finance/report` membaca `m_kategori_dana.warna` (via `LEFT JOIN m_kategori_dana` pada view karena ketiga view tidak memuat kolom `warna`). Proteksi penghapusan kategori yang masih digunakan/bersaldo tetap dipertahankan.
- **Alur Konfirmasi Infaq Publik ↔ WhatsApp ↔ Verifikasi Atomik Admin**:
  - Jamaah mengisi form di `/konfirmasi-infaq` (bisa anonim `Hamba Allah`) → backend menyimpan status `menunggu` dengan kode referensi unik (`GET_LOCK('t_konfirmasi_infaq.kode_referensi')`) → membentuk tautan WhatsApp ke `m_pengaturan_website.telepon`.
  - Admin memverifikasi secara atomik (`SELECT ... FOR UPDATE` + `GET_LOCK` nomor kwitansi): mencatat `t_transaksi` (`MASUK`), menerbitkan `t_kwitansi`, memperbarui status `terverifikasi`, serta menyediakan pesan balasan WA terverifikasi / belum terverifikasi.
- **Multi-Rekening Infaq (1–4 Rekening)**:
  - Disimpan di `m_rekening_donasi` (maks `MAX_DONATION_BANKS = 4`), disinkronkan in-place (update/insert/delete sisa) via `donationBankRepository.js`.
- **Persistensi Pengaturan Infaq (D-21)**:
  - Tersimpan permanen pada `m_pengaturan_website`: `catatan_infaq`, 3 template pesan WA (`template_wa_konfirmasi`, `template_wa_terverifikasi`, `template_wa_belum_terverifikasi`), dan 3 toggle visibilitas (`qris_aktif`, `transfer_bank_aktif`, `konfirmasi_wa_aktif`).
- **Laporan Keuangan, Pencarian Indeks, Filter Kategori & Cetak Lanskap Padat**:
  - Pencarian & pengurutan transaksi sisi klien berbasis indeks ternormalisasi (tanggal multi-format, nominal, uraian, kategori, catatan) melalui `frontend/src/utils/transactionSearch.js`, lengkap dengan filter kategori (`Semua Kategori` atau kategori spesifik) yang aktif dan dipertahankan antar-tab `Kas Masuk`, `Kas Keluar`, serta `Rekap Bulanan` (`buildAdminMonthlyRecap(..., { categoryId })`).
  - Halaman `/admin/laporan/unduh` mendukung filter `Kategori Dana` (`CustomSelect`) serta pilihan orientasi **Potret** (A4 210 × 297 mm per bagian) dan **Lanskap** (A4 297 × 210 mm, *Pemasukan & Pengeluaran berdampingan* + *Resume Saldo* di halaman terakhir), mengekspor PDF maupun PNG/ZIP dengan state kategori & orientasi tersimpan saat navigasi `Pengaturan Unduhan` ↔ `Pratinjau`.
  - Lembar cetak lanskap bersama (`ReportSheet.jsx`, `BalanceSummary.jsx` varian `sheet`, & `reportPagination.js`, dipakai oleh publik `/laporan-keuangan` maupun unduhan lanskap admin) tampil padat dengan header tunggal rata tengah (`MASJID AL-HIDAYAH` + `Laporan Keuangan · <Periode>` dan `· Kategori: <Nama>` bila difilter), panel `Pemasukan`/`Pengeluaran` tipis (`19px`) dengan **tabel 4 kolom** (`Tanggal` `12.5%` format `DD/MM/YYYY` via `formatReportCompactDate` | `Kategori` `20.5%` berwarna + titik bulat sejajar baris pertama, boleh wrap 2 baris rapi | `Uraian` `51.5%` 1 baris ellipsis | `Jumlah` `15.5%` rata kanan `tabular-nums`), seluruh judul kolom rata tengah (`text-align: center`), `vertical-align: top` pada isi baris, garis pemisah vertikal tipis antar kolom (`rgba(0, 107, 0, 0.14)` Pemasukan, `rgba(201, 12, 69, 0.14)` Pengeluaran, serta pada tabel `Resume Saldo`), tinggi baris dasar `17px` adaptif (`+11px` per baris tambahan kategori), ukuran font seragam `8.5px`, judul `Resume Saldo` menyatu di sel header pertama tabel resume (`Resume Saldo | Saldo Awal | Pemasukan | Pengeluaran | Saldo Akhir`) tanpa heading `<h2>` terpisah, paginasi *greedy* berbasis estimasi tinggi baris aktual (`estimateCategoryLines` / `estimateReportRowHeight`, kapasitas `35` baris 1-baris/sisi untuk 1 halaman dan `39`/`34` baris/sisi untuk multi-halaman pada 3 kategori), tanpa footer pada laporan 1 halaman, penanda `Hal. X / Y` pada multi-halaman, serta **zebra striping** lembut (hijau pudar/merah pudar) pada lembar lanskap maupun cetak **potret** (`AdminDownloadSheet.jsx`: Kas Masuk, Kas Keluar, & Rekap Bulanan).
  - Kolom `t_transaksi.keterangan` bersifat internal khusus admin (aktif di form transaksi, detail, pencarian, dan laporan admin; **tidak pernah** diekspos pada `/api/public/finance/report` maupun `/laporan-keuangan`).
- **Penyimpanan Gambar di Database**:
  - Foto masjid (`<= 5 MB`), logo (`<= 2 MB`), dan QRIS (`<= 2 MB`) disimpan di kolom biner tabel profil/pengaturan dan disajikan lewat URL berbasis hash SHA-256 (`/api/public/files/:target/:hash`).
- **Dukungan 2 Nomor Kontak (Kontak 1 Utama + Kontak 2 Opsional)**:
  - Tersimpan pada `m_pengaturan_website` (`telepon`, `keterangan_telepon`, `telepon_2`, `keterangan_telepon_2`) melalui `GET/PUT /api/admin/website-settings` dan disajikan pada `GET /api/public/content` lewat `contact.phones` (tetap kompatibel dengan `contact.information`).
  - Halaman publik `/kontak` merender 1–2 nomor di dalam **tetap 1 card "Telepon / WhatsApp"** dengan tautan `tel:` tersanitasi. **Kontak 1 (`telepon`) tetap menjadi satu-satunya nomor tujuan WhatsApp untuk fitur Konfirmasi Infaq.**
- **Optimasi Mobile Admin (`<= 767px`) & Polishing UI Global (Gelombang 1B, 1C, 2A, 2B, 2C, & 2D)**:
  - *Fixed bottom navigation bar* khusus mobile di `AdminLayout` berisi 5 rute langsung (`Dashboard`, `Transaksi` dengan `aria-label="Kelola Transaksi"`, `Laporan`, `Infaq` + badge `pendingInfaqCount`, dan `Kwitansi`); menu lain diakses melalui tombol hamburger `☰` di topbar. Di sidebar desktop, topbar, dan judul hero `/admin/kelola-dana` label diseragamkan menjadi **`Kelola Transaksi`** (sub-panel aksi berjudul `Catat Transaksi`; path URL `/admin/kelola-dana` tetap).
  - Seluruh breadcrumb statis non-fungsional dihapus di seluruh halaman admin (tombol kembali fungsional tetap dipertahankan); aksi `Duplikat` transaksi dipusatkan di halaman Detail Transaksi (`/admin/laporan/transaksi/:id`) tanpa badge `Masuk`/`Keluar` redundan dan dengan metadata `Kategori dana` rata kanan.
  - Hero `Kelola Transaksi` dan `Riwayat Aktivitas` seragam memakai overlay foto masjid tanpa badge hero (badge `RIWAYAT PERMANEN · TIDAK DAPAT DIHAPUS` dihapus), berproporsi ringkas seragam di desktop (`~216px`), disamakan tingginya dengan hero `Dashboard`/`Laporan` pada mobile (`<= 767px`), dan perataan judulnya disetel ke **kiri atas** (`justify-content: flex-start; align-items: flex-start`).
  - Konsistensi UI Gelombang 2B: seluruh halaman admin non-hero memiliki aksen garis vertikal `4px solid #f49a00` seragam di kiri blok judul (termasuk `Konfirmasi Infaq`, `Pengaturan Infaq`, `Detail`/`Ubah Transaksi`, dan `Pengaturan Unduhan`/`Pratinjau`); pill `Terakhir Update` dihapus dari `Dashboard Keuangan` dan `Resume Saldo per Kategori`; pill `Snapshot` di `Laporan Keuangan` diperkecil/dirapikan; tombol `Muat Ulang` dihapus dari `Konfirmasi Infaq`; badge status `Pengaturan Infaq` dipindah tepat di bawah judul (`X Metode Infaq Aktif` / `Belum Ada Metode Infaq Aktif`) dan badge card tanpa kata `"Lengkap"` (`QRIS Aktif/Nonaktif/Belum Diunggah`, `X Rekening Aktif/Nonaktif`, `Belum Ada Rekening`/`Rekening Belum Siap`, `Aktif`/`Nonaktif`); pada `Laporan Keuangan`, kolom `BULAN` `Rekap Bulanan` desktop selalu `#ffffff` (bebas zebra striping), label kategori mobile (`<= 767px`) tampil tanpa pill dengan titik bulat sejajar rata kiri dan kontras teks AA untuk seluruh 9 preset warna, serta chip `Tahun YYYY` disembunyikan di mobile agar filter `[Kategori ▾]` dan `[Terbaru/Terlama]` sejajar 1 baris.
  - Tombol `+ Tambah Akun` pada `/admin/kelola-akun` memakai warna primer `--admin-green` (`#006b00`); modal `Transfer Dana` memakai `CustomSelect` (`Dari Kategori` & `Ke Kategori` dengan pencegahan kategori ganda) serta urutan baris atas `Nominal` (kiri) dan `Tanggal` (kanan); `AdminCategoryDialog` memakai label `Pilih warna kategori` tanpa catatan otomatis; `OperatingHoursPicker` tampil 1 baris sejajar (`[Setiap hari ▾] [00.00 ▾] – [00.30 ▾]`) tanpa ikon jam/kalender/chip `WIB` dengan `white-space: nowrap` pada kedua trigger waktu; `/admin/konten-profil` memakai pola **Accordion vertikal penuh** (default terlipat, urutan `Misi` → `Program Kemakmuran` → `Sejarah` → `Pengurus`); tabel `Kas Masuk`, `Kas Keluar`, dan `Rekap Bulanan` memakai zebra striping (ganjil `#ffffff`, genap `rgba(0, 107, 0, 0.04)`) di desktop maupun mobile.
  - Pemadatan khusus mobile (`<= 767px`): `Resume Saldo per Kategori` tampil 3 kolom teks bersih tanpa kotak abu-abu; halaman `Konfirmasi Infaq` memakai pola **Master-Detail** (daftar baris ringkas dengan ikon status simbolis, nama pemberi, metadata singkat, nominal, dan chevron yang membuka `InfaqDetailDialog` lengkap beserta tombol aksi) serta `InfaqActionResultBanner` pasca-verifikasi padat 1 baris aksi (`[Unduh PNG]`, `[Kirim WA]`, `[⋯]`) dengan *smooth scroll* otomatis ke banner setelah aksi berhasil; filter *collapsible* pada `/admin/laporan` dan `/admin/activity-log`, 12 modal `<dialog>` admin padat seragam, serta seluruh 7 halaman Konten Website & Pengaturan berfooter ringkas tanpa overflow horizontal.
  - Sistem Desain Global Publik & Animasi Ringan (Gelombang 2C): token `border-radius` terukur di `:root` (`--radius-xs: 6px`, `--radius-sm: 10px`, `--radius-md: 14px`, `--radius-lg: 18px`, `--radius-xl: 24px` sebagai batas maksimum container besar tanpa radius `> 24px`) beserta *nested border radius* (`max(10px, R_outer - padding)`) untuk *card-in-card* (`Kemakmuran Masjid`, `Infaq`, `Agenda`); lebar/padding container global tunggal (`--public-container-width` / `--public-gutter`) yang menyelaraskan 4 halaman publik (`Beranda` termasuk `Transparansi & Akuntabilitas Keuangan`, `Agenda`, `Profil Masjid` termasuk `Pengurus`, & `Kontak`); tombol navbar non-aktif putih bersih `#ffffff`; hero Beranda tanpa `border-radius`, tombol `Profil Masjid` ber-outline putih tegas `2px` + latar kaca halus `rgba(255, 255, 255, 0.24)`, *bleed* `1px` anti-celah kanan, dan *fade* `mask-image` seamless di bawah bangunan masjid; kartu `Pengurus` ringkas tanpa lingkaran avatar dan tinggi alami; animasi GPU-only (`opacity`/`transform`, 0 library) khusus 4 halaman publik: *hero text entrance* CSS (`0/80/160ms`, foto latar tampil instan demi LCP), *scroll reveal* sekali pakai via `frontend/src/utils/usePublicReveal.js` (`IntersectionObserver` dengan stagger `60ms` dan fallback SSR/viewport aman), *micro-interaction* hover/press halus, serta dukungan `@media (prefers-reduced-motion: reduce)` (tidak dipasang pada `.report-sheet` maupun panel Admin).
  - Final Polish Admin & Login Mobile (Gelombang 2C): modal `Transfer Dana` berlatar biru pudar (`#eaf3fc`) dengan tombol simpan biru (`#1f6fb2`); seluruh modal berpasangan `Nominal` & `Tanggal` (`AdminTransactionFields`, `AdminReceiptForm`, `AdminTransfer`) konsisten `Nominal` kiri & `Tanggal` kanan; `<h1>` topbar mobile (`<= 767px`) disembunyikan secara visual (*visually-hidden*); `ReceiptDocument.css` menghapus `text-decoration: line-through` pada nominal kwitansi dibatalkan agar pratinjau bebas garis melintang; hero `Kelola Transaksi` (`KELOLA`/`TRANSAKSI`) dan `Riwayat Aktivitas` (`RIWAYAT`/`AKTIVITAS`) CAPSLOCK 2 baris selaras Dashboard/Laporan; tombol `Transfer Dana` tetap biru saat default & hover/active; Detail Transaksi mobile menampilkan kategori tanpa pill rata kanan (dengan titik bulat berwarna) dan khusus pengeluaran tombol `Hapus` memakai gaya outline merah tegas (`#fff5f5` + `1.5px solid #dc2626`); Pengaturan Infaq mobile mengganti 3 tombol QRIS dengan 1 tombol ikon `Pencil` melayang (`aria-label="Ubah gambar QRIS"`) + popover `useFloatingPopover` kontekstual (`Unggah QRIS` / `Ganti QRIS` & `Hapus`); filter `Riwayat Aktivitas` menghapus `Modul`, default opsi `Semua`, dan tampil 1 baris sejajar pencarian (desktop) / 1 baris 3 kolom kompak saat dibuka (mobile); serta penyelarasan outlier `border-radius` dialog/kartu admin ke token `<= 24px`.
  - Kalibrasi Skala Proporsi, Pemadatan Publik Mobile, & Final Polish Admin (Gelombang 2D): perbaikan 2-lapis *fade*/garis biru tepi foto (`frontend/public/assets/masjid-background.webp` diregenerasi *edge-clamp* 9 px menjadi RGB 100% opaque `1928 × 1089 px` tanpa channel alpha, SHA-256 baru pada indeks `0` `DEFAULT_MASJID_PHOTO_SHA256S` sambil mempertahankan 2 hash lama untuk kompatibilitas DB produksi, ditambah CSS *bleed* defensif `inset: -16px` pada `.hero-image`, `.hero-building-layer`, dan `.admin-login-brand::before`); border tombol `Profil Masjid` hero kembali `1px solid rgba(255, 255, 255, 0.78)`; kalibrasi skala Desktop publik (`--public-container-max: 1200px`, body `14–15.5px`, heading/padding/tinggi peta proporsional anti-"nge-zoom"); navbar mobile pipih (`~48px`, toggle ikon kompak) dengan panel dropdown vertikal putih bersih (rata kiri, ikon, indikator aktif hijau, border `1px solid rgba(0, 107, 0, 0.14)`, `z-index: 30`, `min-height: 44px`); pemadatan 4 halaman publik mobile (statistik Beranda & hitungan Agenda 3 kolom sejajar 1 baris, statistik Profil 2 kolom sejajar 1 baris, padding & peta Kontak ringkas); fallback deskripsi ramah pada panel `Hubungi Takmir` (`ProfilePage.jsx`) dengan batas `max-width: 48%` di Desktop (`>= 1024px`); footer mobile 2 kolom padat dengan `TAUTAN KHUSUS` di kanan; tombol kembali `/konfirmasi-infaq` ringkas `← Kembali ke Kontak` ber-radius `var(--radius-sm)` (tanpa kapsul) + pemadatan mobile; sidebar drawer mobile admin lebih ramping (`min(248px, 70vw)`); penyeragaman padding/radius/judul/tombol seluruh 12 modal `<dialog>` admin (termasuk `Transfer Dana`, `Kategori`, `Kwitansi`, `Infaq`, `Hapus Transaksi`) mengikuti standar ramping `AdminTransactionForm` (`16px` outer / `14px 16px` inner Desktop, `12px` Mobile pada breakpoint `<= 767px`); penyusutan skala tipografi & padding seluruh tabel Desktop Admin (`13px` sel, `11px` header, `min-width: 0`, `overflow-wrap: anywhere` pada kolom teks panjang) untuk `0` horizontal scroll di `1280×800` & `1440×900`; tabel `Kategori Dana` menghapus kolom `No` (sisa `Kategori` kiri + `Aksi` kanan) dengan tombol aksi berkotak `34×34px` di Desktop; tombol modal detail `Konfirmasi Infaq` diringkas menjadi `Unduh Kwitansi` dan `Buka Kwitansi` (1 baris pipih di mobile); Pengaturan Infaq menggabungkan tombol QRIS menjadi 1 tombol dinamis (`Unggah QRIS` saat kosong; `Ganti QRIS` + `Hapus` saat terisi, selaras dengan popover FAB mobile) serta menyediakan aset statis siap unggah `frontend/public/assets/qris-placeholder.png` (`9 KB`); dan Login Pengurus mobile menampilkan hero atas `clamp(160px, 22svh, 200px)` dengan logo, judul, serta paragraf keterangan singkat (`11.5px`).
  - Final Polish Menyeluruh Pre-Deploy (Gelombang 2E + Perbaikan Penutup): penghapusan efek hover lift (`translateY`) pada seluruh kartu publik dan penguatan `usePublicReveal.js` (`threshold: 0`, `MutationObserver`, `ResizeObserver`, `scrollend`, failsafe `1200ms`) agar 0 elemen terjebak `opacity: 0` di Profil/Kontak mobile maupun render asinkron; pemulihan proporsi Hero Beranda (`min-height: max(100svh, 64.5vw)`) & Navbar Desktop pra-2D (tetap tombol non-aktif `#ffffff` teks `#006B00`, full-bleed `inset: -16px`, border tipis tombol `Profil Masjid`, fade bawah halus); kalibrasi ruang napas & tipografi 4 halaman publik mobile, CTA `Lihat Detail` di kanan judul `Agenda & Kegiatan Masjid` mobile, serta pemadatan font footer mobile (`12.5px`/`10.5px`/`9.5px`/`10px`); penyelarasan lebar kontainer `/konfirmasi-infaq` (`width: var(--public-container-width); max-width: none`, `padding-inline: 0`) agar 100% sejajar kiri-kanan dengan seluruh halaman publik lain di Desktop & Mobile, tombol kembali putih bersih, serta penurunan font input/placeholder mobile (`13.5px`/`12.5px`); pembaruan section struktur pengurus (`/profil`: eyebrow `STRUKTUR PENGURUS` dan judul `Takmir Masjid Al-Hidayah` tanpa periode tahun, seluruh kartu pengurus seragam bergaya Hijau Terang tanpa opsi gaya kartu di Admin/Backend dengan batas `note` 150 karakter, sanitasi baca prefix sisa `/^\[\[card:[^\]]+\]\]\s*/i` di `publicContentRepository.js`, `profileContentRepository.js`, dan `ProfilePage.jsx`, serta grid `.profile-members` yang lebih ramping dan lega ber-`margin-inline: auto` — `max-width: 900px` / `column-gap: 26px` / `row-gap: 22px` di Desktop dan `max-width: 344px` / `gap: 14px 12px` di Mobile); penyeragaman panel bawah `/profil` (API, mock, & fallback `ProfilePage.jsx`) menjadi judul `Ingin Berkontribusi?`, keterangan `Punya pertanyaan seputar agenda kegiatan, layanan masjid, atau penyaluran infaq?` (`12.5px` Desktop `max-width: 48%`, `11px` Mobile, `rgba(255, 255, 255, 0.84)`), dan tombol `Hubungi Takmir`; perbaikan specificity CSS nominal kolom `Jumlah` panel `Pengeluaran` cetak lanskap `ReportSheet` (`#c90c45` merah di layar & PNG/PDF); kalibrasi skala, pembersihan copy, penyederhanaan filter halaman publik `/laporan-keuangan` menjadi **hanya `Pilih Bulan`** (`CustomSelect`, default bulan terakhir yang memiliki data, opsi urut terbaru di atas, tanpa 3 preset & tanpa rentang tanggal/dead code `getPresetRange`, sementara filter `/admin/laporan` tetap utuh), dan pemadatan total 3 layar `/laporan-keuangan` Mobile (tombol `← Beranda` & `Unduh` 1 baris atas, kategori transaksi tanpa background pill, `Resume Saldo` kartu vertikal padat 0 horizontal scroll identik `AdminBalanceSummary`, serta penguncian tinggi pasca-skala & `scrollLeft = 0` pada wadah pratinjau lembar A4 tanpa mengganggu ekspor PNG/PDF); animasi slide kiri → kanan + fade backdrop sidebar drawer mobile `AdminLayout`; proporsi hero Login Pengurus mobile ringkas (`clamp(168px, 20.5svh, 186px)`, foto masjid naik ke `center 82%`, jarak putih bersih di atas kartu `Masuk Pengurus` yang tetap terpusat vertikal dan aman pada layar pendek `<= 740px`); penghapusan pill/background kolom `KATEGORI` di 3 tabel Admin Desktop (`Transaksi Terbaru`, `Buku Kas`, `Rekap Bulanan`) menjadi titik + teks berwarna rata kiri; tautan `Detail ›` tanpa kotak di Buku Kas mobile; modal `Detail Konfirmasi Infaq` Desktop melebar ke `620px` agar 4 tombol aksi sejajar 1 baris; rute & halaman `Detail Transfer Dana` (`/admin/kelola-dana/transfer/:id`) dengan modal hapus `AdminTransferDialog` yang mewajibkan konfirmasi ketik `HAPUS`; penyeragaman ukuran font seluruh banner notifikasi/status aksi Admin (`12px` Desktop / `11.5px` Mobile, `line-height: 1.4; font-weight: 500; padding: 8px 14px` / `7px 12px`); serta kalibrasi kepadatan Desktop `Detail Transaksi` & `Ubah Transaksi`.
  - Perbaikan State Sukses `/konfirmasi-infaq` Mobile & Redesign Laporan Potret Padat 3 Halaman (Gelombang 2F):
    - **State sukses `/konfirmasi-infaq` (`InfaqConfirmationPage.jsx`/`.css`)**: perbaikan bug tombol hijau `Buka WhatsApp Pengurus` melar `~240px` di mobile (penyebab: `flex: 1 1 240px` tidak di-reset saat `flex-direction: column`) dengan beralih ke `display: grid` + `flex: 0 0 auto; width: 100%; min-height: 40px` di mobile (`42px` di desktop); ekstraksi komponen `InfaqConfirmationSuccess`; pemadatan heading/ikon/kode referensi/pengingat kuning/tautan bawah di `<= 767px`; ringkasan 2 kolom padat berpasangan (`Nama Pemberi Infaq | Nominal`, `Nomor WhatsApp | Tanggal`, `Metode Pembayaran` penuh + `Catatan` opsional, `label 11px` / `value 13px`); pratinjau `Isi Pesan WhatsApp` memakai `<details>` tersinkronisasi `onToggle` (terlipat default di mobile, terbuka di desktop) + *smooth scroll* ke atas setelah submit sukses.
    - **Lembar cetak potret resmi ramah orang tua (`AdminDownloadSheet.jsx`, `AdminReportDownloadPage.jsx`/`.css`, `adminReportDownloadService.js`, `reportExportService.js`)**: tanpa mengubah orientasi lanskap `ReportSheet`; kop banner rounded solid bertata letak **horizontal terpusat** mengikuti warna tema bagian (**Hijau** `#006b00` untuk `Kas Masuk`, **Merah/Crimson** `#b80d3e` untuk `Kas Keluar`, **Biru** `#1a3f8f` untuk `Rekap Bulanan`) berisi aset emblem putih statis `frontend/public/assets/masjid-emblem-white.png` di kiri (`height: 74px`, tanpa CSS `filter`) sejajar dengan 3 baris teks rata kiri di kanan (`MASJID AL-HIDAYAH SOROLATEN` `Plus Jakarta Sans` extra-bold `800` `21px`, `LAPORAN KEUANGAN` bold `13px`, dan pill periode oval berborder putih tipis + bayangan halus); panel header menampilkan judul bagian di kiri (`KAS MASUK` / `KAS KELUAR` / `REKAP PER KATEGORI DANA` untuk 1 bulan / `REKAP BULANAN` untuk multi-bulan, + `· Lanjutan` bila hal. > 1) dan `Saldo Awal: Rp ...` di kanan; kolom `Kategori`/`Kategori Dana` pada seluruh bagian memakai **warna kategori aktual** (`adminCategoryColorStyle` — titik bulat & teks nama kategori); tabel `Kas Masuk`/`Kas Keluar` berfont `10.5px` (tinggi baris `~24px`, `tfoot` `11px` bold hanya pada halaman terakhir bagian) dengan 5 kolom (`No` kontinu lintas halaman via `rowOffset` & `Tanggal` `DD/MM/YYYY` rata tengah | `Kategori` `20.5%` | `Uraian` `43.5%` | `Jumlah` `17%` rata kanan `tabular-nums`); halaman `Rekap Bulanan` berkerangka Biru dengan **tinggi auto-fit pas konten** (`height: auto`, pratinjau layar `PreviewPage` menyinkronkan tinggi frame via `ResizeObserver` + `document.fonts.ready`, batas paginasi multi-bulan tetap `1123px`), menampilkan 4 kartu KPI pada halaman pertama (`Saldo Awal`, `Total Pemasukan` **hijau** `#007e61`, `Total Pengeluaran` merah `#be123c`, `Saldo Akhir` highlight biru gelap solid), tabel lega `11px` (kolom `Pemasukan` hijau `#007e61`; `No` untuk 1 bulan tanpa nomor di baris `TOTAL`, atau `Bulan` untuk multi-bulan), tanpa blok `Selisih Arus Kas Periode` (catatan transfer/cakupan ditampilkan ringkas via `.admin-download-sheet-note` bila ada); ekspor PNG/PDF mendukung tinggi dinamis per lembar (`resolveAdminPortraitSheetLayout` & `resolvePdfPageSpec`, menyesuaikan orientasi `jsPDF` saat `widthMm > heightMm` serta memakai `widthMm`/`heightMm` per lembar pada `pdf.addImage` agar `Rekap Bulanan` tidak gepeng maupun menyisakan ruang putih kosong, sementara `Kas Masuk`/`Kas Keluar` tetap A4 `595.28 × 841.89 pt`), dan bulan padat normal seperti September 2026 (`14/28/5`) tetap muat tepat **3 halaman**.

- **Remediasi Keamanan Pentest Tahap 2 (`PT-01`–`PT-11`, `PT-13`, 0 perubahan DDL MariaDB):**
  - **Dependensi (`PT-01`)**: `dompurify` transitif (via `jspdf`) diperbarui ke versi aman (`>=3.5.1`) melalui `npm audit fix` (`0 vulnerabilities` pada `npm audit --omit=dev`).
  - **Security Headers, Directory Listing & CSRF (`PT-02`, `PT-06`, `PT-13`)**: `backend/src/middlewares/securityHeaders.js` menambahkan `Content-Security-Policy`, `Permissions-Policy`, dan `Strict-Transport-Security` (khusus `production`), serta menolak `403` pada request mutasi (`POST`/`PUT`/`PATCH`/`DELETE`) bila header `Origin` hadir di luar `CORS_ORIGIN` (termasuk `Origin: null`). Template `~/public_html/.htaccess` siap-tempel (termasuk `Options -Indexes`, blokir dotfiles, redirect `301` `HTTP`/`www` → `https://masjidalhidayahsorolaten.my.id`, dan CSP yang mendukung `style-src 'unsafe-inline'`, `data:`/`blob:`, serta Google Maps embed) tersedia di `docs/CPANEL_HTACCESS_SECURITY.txt`.
  - **Sesi, Revokasi JWT & TTL `<= 24 Jam` (`PT-03`, `PT-08`)**: `AUTH_TOKEN_TTL_MS` dan `signAdminToken` dibatasi keras `<= 24 jam` (`86400000` ms, default 8 jam). JWT admin memuat `jti` (direvokasi pada *in-memory store* auto-prune saat logout) dan klaim `ver` (HMAC `password_hash + role`, dicocokkan terhadap `findAccountAuthStateById` di `requireAdminAuth` sehingga ubah password atau role langsung menggugurkan sesi lama `401`). Respons JSON login menghapus `data.token`; `app.set('etag', false)` (tetap mempertahankan `ETag` manual di `GET /api/public/files/:target/:hash`) dan `noStoreMiddleware` memasang `Cache-Control: no-store` pada `/api/admin/*`, `/api/public/report*`, serta `/api/public/finance/report`.
  - **Lockout & Constant-Time Login (`PT-05`, `PT-09`)**: `createAccountLockout` mengunci sementara email ter-normalisasi selama 15 menit (`429` + `Retry-After`) setelah 5 gagal login berturut-turut lintas IP (reset saat login berhasil). `loginAdmin` tetap menjalankan `bcrypt` cost-12 dummy hash saat email tidak ditemukan agar waktu respons seragam.
  - **Validasi Anti-XSS & Kebijakan Password (`PT-04`, `PT-07`)**: helper bersama `backend/src/utils/inputSecurity.js` dan `frontend/src/utils/inputSecurity.js` menolak `<`/`>`, `javascript:`, `vbscript:`, `data:text/html`, dan atribut `on*=` pada seluruh input teks bebas (tetap mengizinkan tanda baca wajar bahasa Indonesia seperti `Jum'at`, serta mengecualikan field `password`/`code`). Pembuatan/perubahan password akun pengurus (bila diisi) mewajibkan min 8 karakter kombinasi huruf besar, kecil, angka, simbol, dan anti-password-lemah/email; perubahan kode akses laporan mewajibkan min 8 karakter kombinasi huruf dan angka serta anti-pola-trivial (tanpa memblokir login/verifikasi akun lama).
  - **Health Check & Validasi Gambar Penuh (`PT-10`, `PT-11`)**: `GET /api/health/db` hanya mengembalikan `{ status: 'ok' }` saat `NODE_ENV=production`. `backend/src/utils/imageFile.js` memvalidasi struktur biner penuh PNG (`IHDR`..`IEND`, 0 *trailing bytes*), JPEG (`SOI`..`SOF`..`SOS`..`EOI`, tolak *trailing* non-padding), dan WebP (`RIFF` size + `VP8 `/`VP8L`/`VP8X`, 0 *trailing bytes*).

---

## 5. Ringkasan Skema MariaDB Aktual

Database produksi: `masjidal_keu` (MariaDB 10.11, `utf8mb4`, sesi UTC `+00:00`, tanpa prefix schema).

- **10 Tabel Master (`m_`)**: `m_pengguna`, `m_profil_masjid`, `m_misi_masjid`, `m_program_masjid`, `m_sejarah_masjid`, `m_pengurus`, `m_agenda`, `m_pengaturan_website`, `m_rekening_donasi`, `m_kategori_dana`.
- **5 Tabel Transaksi & Log (`t_`)**: `t_transaksi`, `t_transfer_dana`, `t_kwitansi`, `t_konfirmasi_infaq`, `t_activity_log`.
- **3 View (`v_`)**:
  - `v_saldo_kategori_dana` (agregasi saldo awal, masuk/keluar, transfer, saldo terkini per kategori).
  - `v_transaksi_lengkap` (transaksi bergabung kategori/pengguna/kwitansi + kolom `keterangan` untuk query admin).
  - `v_rekap_bulanan_per_dana` (rekap saldo awal/masuk/keluar/akhir per bulan dan kategori).
- **Trigger & Integritas Penting**:
  - **Trigger saldo**: menjaga `m_kategori_dana.saldo_terkini` otomatis pada perubahan `t_transaksi` dan `t_transfer_dana`, serta menolak saldo negatif (`SIGNAL SQLSTATE '23514'`, errno `1644`).
  - **Trigger audit & log**: mengisi `created_by`/`updated_by` dan mencatat `t_activity_log` dari variabel sesi `@app_user_id` (diatur & di-reset ke `NULL` oleh `withDatabaseTransaction`); log `t_konfirmasi_infaq` hanya aktif pada aksi admin (`UPDATE`/`DELETE`) sehingga submit publik anonim tetap aman.
  - **FK `fk_t_konfirmasi_infaq_verified_by` (`ON DELETE RESTRICT`)**: akun `m_pengguna` yang pernah memverifikasi infaq (atau memiliki riwayat transaksi/aktivitas) tidak dapat dihapus (`errno 1451` → HTTP `400` di `adminManagementRepository.js`) dan harus dinonaktifkan.
  - **Penghapusan transaksi hasil verifikasi**: `deleteTransactionById` lebih dulu menyetel `t_konfirmasi_infaq.transaksi_id = NULL` dalam transaksi DB agar penghapusan transaksi dari Detail Transaksi tidak terhalang relasi FK.

---

## 6. Baseline Perintah Verifikasi

Jalankan dari root repository (`/Users/nobody79/Project/sistem-keuangan-masjid`):

```bash
npm run lint                         # Frontend oxlint + Backend node --check (daftar file manual)
npm run test                         # Unit & integration test frontend + backend (node --test)
npm run build                        # Build produksi frontend -> frontend/dist/
npm run db:check --workspace backend # Uji koneksi read-only MariaDB, utf8mb4, TZ UTC, & isolasi @app_user_id
```

Utilitas pengembangan tambahan: `npm run dev:frontend`, `npm run dev:backend`, `npm run db:seed-images --workspace backend`.
