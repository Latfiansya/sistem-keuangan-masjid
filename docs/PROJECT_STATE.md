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
  - Autentikasi admin via Bearer token / cookie HttpOnly (`ADMIN_AUTH_REQUIRED` wajib aktif di `production`, `AUTH_SECRET` min 32 karakter); akses laporan publik memakai sandi bersama + cookie/token sesi.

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
| `/admin/kelola-dana` | Keuangan (pemasukan, pengeluaran, transfer) | `AdminFundsPage.jsx` |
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
| `GET` | `/api/health`, `/api/health/db` | Publik |
| `GET` | `/api/public/content`, `/api/public/agenda` | Publik |
| `GET` | `/api/public/files/:target/:hash` | Publik (`target`: `masjid-photo`, `logo`, `qris`) |
| `POST` | `/api/public/report/check-password` | Publik + `passwordRateLimiter`; set cookie sesi laporan |
| `GET` | `/api/public/finance/report` | Sesi kode akses laporan (cookie/token) |
| `POST` | `/api/public/infaq-confirmations` | Publik + `infaqRateLimiter` (default 8 req / 5 menit) |

### Autentikasi & Panel Admin
| Method | Path | Auth / Role |
| :--- | :--- | :--- |
| `POST` | `/api/admin/auth/login` | Publik + `loginRateLimiter` (set cookie + kembalikan token) |
| `POST` | `/api/admin/auth/logout` | Publik (hapus cookie sesi) |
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

- **Kwitansi Mandiri Pemasukan/Pengeluaran + Pencarian Cepat + PNG <100 KB**:
  - `t_kwitansi.jenis` mendukung `pemasukan` dan `pengeluaran`; `transaksi_id` nullable (kwitansi mandiri tidak menulis ke `t_transaksi`).
  - Status batal ditentukan murni dari `dibatalkan_at IS NOT NULL`; penomoran serial diamankan dengan `GET_LOCK('t_kwitansi.no_kwitansi')`.
  - Section `Riwayat Kwitansi` mendukung pencarian cepat sisi klien (debounce `150ms`) via `frontend/src/utils/receiptSearch.js` mencakup nomor, pemberi/penerima, keperluan, jenis, kategori, metode, tanggal multi-format, dan nominal.
  - Ekspor PNG (`adminReceiptExportService.js` + `pngCompressor.js`) memakai `html-to-image`, sudut melengkung transparan (`radius: 20`), dan kuantisasi RGB adaptif agar ukuran file `< 100 KB`.
- **Alur Konfirmasi Infaq Publik ↔ WhatsApp ↔ Verifikasi Atomik Admin**:
  - Jamaah mengisi form di `/konfirmasi-infaq` (bisa anonim `Hamba Allah`) → backend menyimpan status `menunggu` dengan kode referensi unik (`GET_LOCK('t_konfirmasi_infaq.kode_referensi')`) → membentuk tautan WhatsApp ke `m_pengaturan_website.telepon`.
  - Admin memverifikasi secara atomik (`SELECT ... FOR UPDATE` + `GET_LOCK` nomor kwitansi): mencatat `t_transaksi` (`MASUK`), menerbitkan `t_kwitansi`, memperbarui status `terverifikasi`, serta menyediakan pesan balasan WA terverifikasi / belum terverifikasi.
- **Multi-Rekening Infaq (1–4 Rekening)**:
  - Disimpan di `m_rekening_donasi` (maks `MAX_DONATION_BANKS = 4`), disinkronkan in-place (update/insert/delete sisa) via `donationBankRepository.js`.
- **Persistensi Pengaturan Infaq (D-21)**:
  - Tersimpan permanen pada `m_pengaturan_website`: `catatan_infaq`, 3 template pesan WA (`template_wa_konfirmasi`, `template_wa_terverifikasi`, `template_wa_belum_terverifikasi`), dan 3 toggle visibilitas (`qris_aktif`, `transfer_bank_aktif`, `konfirmasi_wa_aktif`).
- **Laporan Keuangan, Pencarian Indeks & Kolom Internal `keterangan`**:
  - Pencarian & pengurutan transaksi sisi klien berbasis indeks ternormalisasi (tanggal multi-format, nominal, uraian, kategori, catatan) melalui `frontend/src/utils/transactionSearch.js`, lengkap dengan ekspor PDF & PNG.
  - Kolom `t_transaksi.keterangan` bersifat internal khusus admin (aktif di form transaksi, detail, pencarian, dan laporan admin; **tidak pernah** diekspos pada `/api/public/finance/report` maupun `/laporan-keuangan`).
- **Penyimpanan Gambar di Database**:
  - Foto masjid (`<= 5 MB`), logo (`<= 2 MB`), dan QRIS (`<= 2 MB`) disimpan di kolom biner tabel profil/pengaturan dan disajikan lewat URL berbasis hash SHA-256 (`/api/public/files/:target/:hash`).
- **Dukungan 2 Nomor Kontak (Kontak 1 Utama + Kontak 2 Opsional)**:
  - Tersimpan pada `m_pengaturan_website` (`telepon`, `keterangan_telepon`, `telepon_2`, `keterangan_telepon_2`) melalui `GET/PUT /api/admin/website-settings` dan disajikan pada `GET /api/public/content` lewat `contact.phones` (tetap kompatibel dengan `contact.information`).
  - Halaman publik `/kontak` merender 1–2 nomor di dalam **tetap 1 card "Telepon / WhatsApp"** dengan tautan `tel:` tersanitasi. **Kontak 1 (`telepon`) tetap menjadi satu-satunya nomor tujuan WhatsApp untuk fitur Konfirmasi Infaq.**
- **Optimasi Mobile Admin (`<= 767px`) & Polishing UI Global**:
  - *Fixed bottom navigation bar* khusus mobile di `AdminLayout` berisi 5 rute langsung (`Dashboard`, `Kelola Dana`, `Laporan`, `Infaq` + badge `pendingInfaqCount`, dan `Kwitansi`); menu lain diakses melalui tombol hamburger `☰` di topbar.
  - Seluruh breadcrumb statis non-fungsional dihapus di seluruh halaman admin (tombol kembali fungsional tetap dipertahankan); aksi `Duplikat` transaksi dipusatkan di halaman Detail Transaksi (`/admin/laporan/transaksi/:id`); modal Transfer Dana memakai radio button kategori ringkas (`Dari Kategori` & `Ke Kategori`) dengan proteksi kategori ganda; hero `Kelola Dana` (tanpa badge `MANAJEMEN TRANSAKSI`) dan `Riwayat Aktivitas` seragam memakai overlay foto masjid.
  - Pemadatan menyeluruh di `<= 767px` (desktop `> 767px` utuh): skala tombol aksi konten kompak (`34–38px`, ikon `32×32px`), 12 modal `<dialog>` admin padat seragam (field pendek 2 kolom & catatan opsional *collapsible*), filter *collapsible* pada `/admin/laporan` (termasuk 2 baris filter buku kas & 1 baris kontrol Rekap Bulanan) dan `/admin/activity-log` (grid 2×2), kartu `Konfirmasi Infaq` dengan statistik 3 kolom 1 baris, filter status 2×2, tombol 2 kolom 1 baris (`Menunggu`/`Belum Terverifikasi`), serta popover `[⋯]` (`useFloatingPopover`) untuk aksi sekunder kartu `Terverifikasi`, tab 4 bagian pada `/admin/konten-profil`, baris bersih `Kategori Dana`, serta seluruh 7 halaman Konten Website & Pengaturan berfooter 1 baris ringkas tanpa overflow horizontal.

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
