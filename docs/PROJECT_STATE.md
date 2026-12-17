# Kondisi Aktual Proyek (`PROJECT_STATE`)

Referensi hidup kondisi kode aktual **Sistem Keuangan Masjid Al-Hidayah** untuk onboarding cepat sesi coding agent. Dibaca bersama `AGENTS.md`.

**Baseline Commit Aktual (`main`):** `d7333c9` (`merge: sinkronkan 11 suite browser QA dan perbaiki 2 bug state frontend`)
- **Capaian Terakhir:** Gelombang 1B–2F (optimasi mobile admin, sistem desain publik, cetak lanskap 4 kolom & potret padat 3 halaman, state sukses `/konfirmasi-infaq`), Remediasi Keamanan Pentest Tahap 2 (`d855cc5` / `2debeeb`), Sinkronisasi 11 Suite Browser QA + perbaikan 2 bug state frontend (`b83e20c` / `d7333c9`), serta setup rilis bersih GitLab UMY (`release/gitlab` @ `e1a7060`).

---

## 1. Arsitektur, Deployment cPanel & Topologi Branch

### Struktur Monorepo Lokal (npm workspaces)
- **Runtime**: Node.js `>=24.0.0`, npm `>=10.0.0` (`package.json` root mengelola workspace `frontend` dan `backend`).
- **Frontend (`frontend/`)**: React `19.3.1`, Vite `8.3.6`, Tailwind CSS `4.3.4` (`@tailwindcss/vite`), React Router `8.5.1`, `lucide-react`, `html-to-image`, `jspdf`, `jszip`, `oxlint`.
  - Sumber data dikontrol `VITE_DATA_SOURCE` (`mock` default saat dev, `api` default saat `PROD`), base URL default `/api` (Vite dev server port `5173` mem-proxy `/api` → `http://127.0.0.1:3000`).
  - Seluruh akses data lewat `frontend/src/services/`; 0 kontrol form native (`CustomSelect`, `CustomDatePicker`, `CustomTimePicker`, `OperatingHoursPicker`).
- **Backend (`backend/`)**: Express `5.3.0`, `mysql2/promise` `3.26.0`, `bcryptjs` `3.0.3`, ESM (`"type": "module"`).
  - Arsitektur berlapis: `routes/` → `controllers/` → `services/` → `repositories/` + `middlewares/` + `config/` + `utils/`.
  - Pool MariaDB (`src/config/database.js`) menyetel `SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci` dan `SET time_zone = '+00:00'` pada tiap koneksi; default `connectionLimit: 6`, `dateStrings: true`, `multipleStatements: false`.

### Topologi Produksi cPanel
- **Frontend statis**: hasil `npm run build` (`frontend/dist/`) disalin ke `~/public_html/`.
  - Referensi blok keamanan Apache/cPanel untuk `~/public_html/.htaccess` (`Options -Indexes`, blokir dotfiles, redirect `301` `HTTP`/`www` → `https://masjidalhidayahsorolaten.my.id`, bypass `/api`, SPA fallback, serta header keamanan + CSP produksi) tersimpan di `docs/CPANEL_HTACCESS_SECURITY.txt`.
- **Backend mandiri**: direktori `backend/` ditempatkan di `~/api-masjid/` pada Node.js `24.22.1` (cPanel Node.js App / Passenger).
  - Entrypoint Passenger menggunakan CommonJS `backend/app.cjs`, yang memuat `.env` via `process.loadEnvFile()` lalu melakukan dynamic `import('./src/server.js')`.
  - Base path API default `/api`, `trust proxy` default `1` saat `NODE_ENV=production`.
- **Database produksi**: MariaDB `10.11`, nama database `masjidal_keu` (PostgreSQL sudah sepenuhnya dibersihkan).

### Topologi Branch & Rilis
- **`main` (remote `origin` — GitHub)**: branch pengembangan stabil utama; menyimpan kode lengkap beserta *living docs* internal (`AGENTS.md`, `docs/PROJECT_STATE.md`, dan dokumen referensi).
- **`release/gitlab` (remote `gitlab/main` — GitLab UMY)**: branch rilis bersih untuk pengumpulan/arsip proyek; memperbarui `README.md` dan menghapus seluruh dokumen internal AI/arsip pengembangan (`AGENTS.md`, `docs/PROJECT_STATE.md`, dll.).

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
| `POST` | `/api/public/report/check-password` | Publik + `passwordRateLimiter`; set cookie sesi laporan `HttpOnly` |
| `GET` | `/api/public/finance/report` | Sesi kode akses laporan (cookie/token) |
| `POST` | `/api/public/infaq-confirmations` | Publik + `infaqRateLimiter` (default 8 req / 5 menit) |

### Autentikasi & Panel Admin
| Method | Path | Auth / Role |
| :--- | :--- | :--- |
| `POST` | `/api/admin/auth/login` | Publik + `loginRateLimiter` + *account lockout* per email (5 gagal → 15 menit `429`); set cookie `HttpOnly` (tanpa `token` di JSON) |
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

## 4. Ringkasan Fitur Inti, Keamanan & Perbaikan Terbaru

### Fitur Inti Aktif
- **Kwitansi Mandiri Pemasukan/Pengeluaran + PNG < 100 KB**: `t_kwitansi.jenis` mendukung `pemasukan` & `pengeluaran` (`transaksi_id` nullable), pembatalan murni via `dibatalkan_at IS NOT NULL`, penomoran serial via `GET_LOCK('t_kwitansi.no_kwitansi')`. Kartu lanskap `1200 × 410 px` (`ReceiptDocument.jsx`) memakai emblem hijau statis `frontend/public/assets/masjid-emblem-green.png`, pencarian cepat debounce `150ms` (`receiptSearch.js`), modal `ReceiptPreviewDialog` (`Unduh PNG` / `Bagikan`), serta kompresi RGB adaptif `< 100 KB` (`pngCompressor.js`, dipakai bersama oleh `/admin/kwitansi` & `/admin/konfirmasi-infaq`).
- **Persistensi Warna Kategori Dana (`m_kategori_dana.warna`)**: 9 preset warna allowlist (`red`, `orange`, `gold`, `yellow`, `lime`, `green`, `blue`, `teal`, `purple`) dengan fallback aman `resolveCategoryColor`, dibaca di dashboard, kategori, laporan admin/publik, dan cetak (via `LEFT JOIN m_kategori_dana`).
- **Konfirmasi Infaq Publik ↔ WhatsApp ↔ Verifikasi Atomik Admin**: form `/konfirmasi-infaq` (bisa anonim `Hamba Allah`) menghasilkan kode referensi unik (`GET_LOCK`) dan tautan WA ke Kontak 1 (`m_pengaturan_website.telepon`); state sukses mobile (`InfaqConfirmationSuccess`) memakai grid padat, ringkasan 2 kolom berpasangan, dan pratinjau pesan WA `<details>` terlipat default di mobile. Verifikasi admin atomik (`SELECT ... FOR UPDATE` + `GET_LOCK`) mencatat `t_transaksi` (`MASUK`) + menerbitkan `t_kwitansi`.
- **Multi-Rekening & Pengaturan Infaq**: 1–4 rekening di `m_rekening_donasi` (`MAX_DONATION_BANKS = 4`); catatan, 3 template WA, dan 3 toggle visibilitas (`qris_aktif`, `transfer_bank_aktif`, `konfirmasi_wa_aktif`) tersimpan di `m_pengaturan_website`.
- **Laporan Keuangan, Filter Kategori & Cetak Lanskap/Potret**:
  - Pencarian klien terindeks (`transactionSearch.js`) + filter kategori dipertahankan lintas tab `Kas Masuk`, `Kas Keluar`, & `Rekap Bulanan`. Filter halaman publik `/laporan-keuangan` disederhanakan menjadi `Pilih Bulan` (`CustomSelect`, default bulan terakhir berdata).
  - **Cetak Lanskap (`ReportSheet.jsx`)**: A4 `297 × 210 mm`, Pemasukan & Pengeluaran berdampingan (tabel 4 kolom: `Tanggal`, `Kategori`, `Uraian`, `Jumlah`), paginasi *greedy* berbasis tinggi baris aktual, dan `Resume Saldo` di halaman terakhir.
  - **Cetak Potret (`AdminDownloadSheet.jsx`)**: 3 bagian bertema warna (Hijau `Kas Masuk`, Crimson `Kas Keluar`, Biru `Rekap Bulanan` dengan tinggi auto-fit konten + 4 kartu KPI), kop emblem putih `frontend/public/assets/masjid-emblem-white.png`, ekspor PNG/PDF/ZIP mendukung tinggi dinamis per lembar (`resolvePdfPageSpec`).
- **Penyimpanan Gambar DB & 2 Nomor Kontak**: foto masjid (`<= 5 MB`), logo (`<= 2 MB`), dan QRIS (`<= 2 MB`) disimpan di kolom biner DB dan disajikan via `/api/public/files/:target/:hash` (ETag SHA-256). Mendukung 2 nomor kontak (`telepon` utama + `telepon_2` opsional) pada 1 card `/kontak`; Kontak 1 tetap satu-satunya tujuan WA Konfirmasi Infaq.
- **UI Mobile Admin & Sistem Desain Publik (Gelombang 1B–2F)**: *fixed bottom navigation* 5 menu di mobile admin (`<= 767px`), animasi drawer slide, penyeragaman 12 modal `<dialog>`, pola Master-Detail `Konfirmasi Infaq`, accordion `/admin/konten-profil`, rute `Detail Transfer Dana` (`/admin/kelola-dana/transfer/:id`) dengan konfirmasi ketik `HAPUS`, token radius `<= 24px`, kontainer publik seragam (`--public-container-width`), serta animasi *scroll reveal* GPU-only (`usePublicReveal.js`) khusus 4 halaman publik.

### Keamanan Aplikasi & Deploy cPanel (Remediasi Pentest Tahap 2: `PT-01`–`PT-11`, `PT-13`, 0 DDL)
- **Sesi Admin & Kontrol Akses**: cookie `HttpOnly` (`ADMIN_AUTH_REQUIRED` wajib aktif di `production`, `AUTH_SECRET` min 32 karakter, respons login tanpa `data.token`), batas TTL keras `<= 24 jam` (`86400000` ms, default 8 jam). Setiap request `requireAdminAuth` memeriksa revokasi `jti` (di memori saat logout) serta memvalidasi akun aktif, role, dan klaim `ver` (HMAC `password_hash + role`) terhadap `m_pengguna` di MariaDB (`findAccountAuthStateById`) sehingga ubah password, ubah role, atau penonaktifan akun langsung menggugurkan sesi lama (`401`/`403`). Role guard **Super Admin only** (`403`) melindungi seluruh `/api/admin/accounts*`.
- **Rate Limiting, Lockout & Constant-Time Login**: `loginRateLimiter`, `passwordRateLimiter`, dan `infaqRateLimiter` per IP + `createAccountLockout` per email ter-normalisasi (5 gagal berturut-turut → kunci 15 menit `429` + `Retry-After`, reset saat sukses). `loginAdmin` menjalankan `bcrypt` cost-12 dummy hash saat email tidak ditemukan agar waktu respons seragam.
- **Validasi Input Anti-XSS, Password & Upload Gambar**: `backend/src/utils/inputSecurity.js` & `frontend/src/utils/inputSecurity.js` menolak `<`/`>`, `javascript:`, `vbscript:`, `data:text/html`, dan `on*=` pada teks bebas (pengecualian field `password`/`code`). Kebijakan password akun baru/ubah (min 8 karakter: huruf besar, kecil, angka, simbol, anti-lemah) dan kode akses laporan baru (min 8 karakter huruf+angka, anti-trivial). `backend/src/utils/imageFile.js` memvalidasi struktur biner penuh PNG (`IHDR`..`IEND`, 0 *trailing bytes*), JPEG (`SOI`..`SOF`..`SOS`..`EOI`), dan WebP (`RIFF` + `VP8`/`VP8L`/`VP8X`).
- **Security Headers, CSRF, Cache & Privasi**: `securityHeaders.js` memasang `CSP`, `Permissions-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `CORP`, dan `HSTS` (produksi), menolak `403` untuk request mutasi dengan `Origin` di luar `CORS_ORIGIN` (termasuk `Origin: null`), serta memasang `Cache-Control: no-store` (`noStoreMiddleware`) dan menonaktifkan ETag global (`app.set('etag', false)`) pada endpoint sensitif. Kolom internal `t_transaksi.keterangan` tidak pernah diekspos ke endpoint/tampilan publik; `GET /api/health/db` hanya mengembalikan `{ status: 'ok' }` saat produksi; `dompurify` transitif diperbarui (`0 vulnerabilities` pada `npm audit --omit=dev`).
- **Hardening cPanel**: `docs/CPANEL_HTACCESS_SECURITY.txt` menjadi acuan baku penempelan blok keamanan di `~/public_html/.htaccess`.

### Perbaikan State Frontend Terbaru (`b83e20c` / `d7333c9`)
- **`frontend/src/components/AdminLayout.jsx`**: menyimpan `navigate` di `useRef` (`navigateRef`) sehingga efek `loadWorkspace` hanya bergantung pada `[loadWorkspace]` dan berjalan sekali saat *mount*, mencegah request API berulang setiap kali berpindah antar halaman admin.
- **`frontend/src/pages/AdminDonationPage.jsx`**: memperbaiki kondisi *disabled* tombol `Batal` menjadi `disabled={saving || (!hasChanges && !imageBusy)}` agar pengguna tetap bisa membatalkan saat proses decode gambar QRIS berlangsung.

---

## 5. Ringkasan Skema MariaDB Aktual

Database produksi: `masjidal_keu` (MariaDB 10.11, `utf8mb4`, sesi UTC `+00:00`, tanpa prefix schema).

- **10 Tabel Master (`m_`)**: `m_pengguna`, `m_profil_masjid`, `m_misi_masjid`, `m_program_masjid`, `m_sejarah_masjid`, `m_pengurus`, `m_agenda`, `m_pengaturan_website`, `m_rekening_donasi`, `m_kategori_dana`.
- **5 Tabel Transaksi & Log (`t_`)**: `t_transaksi`, `t_transfer_dana`, `t_kwitansi`, `t_konfirmasi_infaq`, `t_activity_log`.
- **3 View (`v_`)**: `v_saldo_kategori_dana`, `v_transaksi_lengkap` (menyertakan `keterangan` khusus admin), `v_rekap_bulanan_per_dana`.
- **Trigger & Integritas Penting**:
  - **Trigger saldo**: memperbarui `m_kategori_dana.saldo_terkini` otomatis pada perubahan `t_transaksi` & `t_transfer_dana`, serta menolak saldo negatif (`SQLSTATE '23514'`, errno `1644`).
  - **Trigger audit & log**: mengisi `created_by`/`updated_by` dan mencatat `t_activity_log` dari `@app_user_id` (dikelola & di-reset ke `NULL` oleh `withDatabaseTransaction`); log `t_konfirmasi_infaq` hanya aktif pada aksi admin (`UPDATE`/`DELETE`).
  - **Integritas FK**: `fk_t_konfirmasi_infaq_verified_by` (`ON DELETE RESTRICT`) mencegah penghapusan akun yang memiliki riwayat verifikasi/transaksi (`errno 1451` → HTTP `400`, harus dinonaktifkan). `deleteTransactionById` lebih dulu menyetel `t_konfirmasi_infaq.transaksi_id = NULL` dalam transaksi DB.

---

## 6. Baseline Pengujian & Perintah Verifikasi

### Cakupan Suite Uji Aktual
- **Backend (`backend/test/` — 17 file suite, `node --test`)**: API publik, laporan keuangan, transaksi, transfer dana, kategori, kwitansi, konfirmasi infaq, pengaturan & konten profil, unggah berkas, autentikasi & manajemen akun, konfigurasi/repositori MariaDB, utilitas keamanan, dan suite remediasi pentest (`pentestSecurity.test.js`).
- **Frontend Unit (`frontend/test/` — 39 file suite non-browser, `node --test --test-concurrency=4`)**: lapisan `services/`, pencarian transaksi/kwitansi, ekspor laporan & kompresi PNG, kontrol form kustom, `input-security.test.js`, dan logika halaman publik/admin.
- **Frontend Browser QA (`frontend/test/*.browser.test.js` — 11 file suite)**: seluruh 11 suite (`admin-categories`, `admin-dashboard`, `admin-donation`, `admin-finance-report`, `admin-funds`, `admin-header`, `admin-login`, `admin-receipt`, `admin-report-download`, `admin-transactions`, `report-access`) telah disinkronkan penuh dengan UI kustom, animasi drawer, debounce, diksi wajib, dan mode API aktual.

### Perintah Verifikasi
Jalankan dari root repository (`/Users/nobody79/Project/sistem-keuangan-masjid`):

```bash
npm run lint                         # Frontend oxlint + Backend node --check (daftar file manual di backend/package.json)
npm run test                         # Seluruh unit, integration, & browser QA test frontend + backend
npm run build                        # Build produksi frontend -> frontend/dist/
npm run db:check --workspace backend # Uji koneksi read-only MariaDB, utf8mb4, TZ UTC, & isolasi @app_user_id
```

Utilitas pengembangan tambahan: `npm run dev:frontend`, `npm run dev:backend`, `npm run start:backend`, `npm run db:seed-images --workspace backend`.
