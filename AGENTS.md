# Aturan Coding Agent

## 1. Protokol Sesi Baru
- Di awal setiap sesi baru, cukup baca `AGENTS.md` dan `docs/PROJECT_STATE.md` sebagai acuan utama kondisi aktual proyek.
- Jangan membaca dokumen arsip historis di `docs/` (`FRONTEND_HANDOFF.md`, `RINGKASAN_BACKEND.md`, `DESIGN_MAP.md`, `PROGRESS.md`, `BACKEND_TASK_*`, `DATABASE_TASK_*`, `SOP*`, dll.) kecuali diminta secara eksplisit oleh pengguna.
- Jangan mengubah atau menghapus dokumen arsip historis di `docs/` tanpa instruksi pengguna.

## 2. Komunikasi & Prinsip Kode
- Seluruh komunikasi, laporan, dokumentasi, komentar penjelas, dan saran pesan commit menggunakan bahasa Indonesia. Identifier dan sintaks kode boleh berbahasa Inggris.
- Utamakan kode sederhana, fungsional, dan mudah dipahami; jangan membuat abstraksi atau direktori sebelum diperlukan.
- Jangan menambah dependency tanpa kebutuhan yang jelas.
- Bekerja hanya di repository ini dan jangan mengubah pekerjaan bagian lain tanpa relevansi dengan tugas.

## 3. Stack Aktual Proyek
- **Frontend**: React 19, Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), React Router 8, `lucide-react`, `oxlint`, Node test runner (`node --test`).
- **Backend**: Node.js >=24 (produksi cPanel Node `24.22.1`), Express 5, `mysql2/promise`, `bcryptjs`, ESM (`"type": "module"`) dengan entrypoint CommonJS `backend/app.cjs` untuk Passenger/cPanel.
- **Database**: MariaDB 10.11 (produksi cPanel `masjidal_keu`). PostgreSQL (`pg`) sudah tidak digunakan dan telah dibersihkan dari proyek.

## 4. Aturan Frontend, UI & Diksi
- Frontend wajib menggunakan lapisan `frontend/src/services/` untuk seluruh data dinamis; komponen tidak memanggil API secara langsung.
- Mode `mock` (`VITE_DATA_SOURCE=mock`) harus tetap bisa berjalan tanpa backend; build produksi otomatis menggunakan mode `api`.
- Jangan mengarang desain atau URL Figma yang belum final; implementasi visual mengikuti frame resmi pengguna.
- **Diksi wajib (konsisten di seluruh UI & copy)**:
  - `Infaq` (memakai huruf `Q`, bukan `Infak`)
  - `Pemberi Infaq`
  - `Ubah` (bukan `Edit`)
  - `Riwayat Aktivitas`
  - `Pindai QRIS`
- **WAJIB 0 kontrol form native**: dilarang memakai `<select>`, `<input type="date">`, `<input type="time">`, maupun `<input type="month">`. Selalu gunakan komponen kustom proyek: `CustomSelect`, `CustomDatePicker`, `CustomTimePicker`, dan `OperatingHoursPicker`.

## 5. Aturan Database & Backend (MariaDB 10.11)
- **Tanpa prefix schema**: jangan menulis prefix `keu_masjid.` pada query; gunakan nama tabel/view langsung (mis. `m_pengguna`, `t_transaksi`, `v_saldo_kategori_dana`).
- **Sintaks MariaDB murni**: dilarang memakai sintaks PostgreSQL seperti `RETURNING` atau `ON CONFLICT`. Gunakan `insertId` + `SELECT` lanjutan atau `INSERT ... ON DUPLICATE KEY UPDATE`.
- **Normalisasi boolean**: wajib memakai `toBool()` dari `backend/src/config/database.js` untuk membaca kolom `TINYINT(1)` dan hasil ekspresi `EXISTS`/logika MariaDB.
- **Transaksi & isolasi `@app_user_id`**: seluruh operasi tulis/audit wajib memakai `withDatabaseTransaction(...)` agar variabel sesi `@app_user_id` terpasang selama transaksi dan selalu di-reset ke `NULL` di blok `finally` (juga gunakan opsi `advisoryLockKey` untuk penomoran serial via `GET_LOCK` sebelum `BEGIN` dan `RELEASE_LOCK` setelah `COMMIT`/`ROLLBACK`).
- **Bebas error 1442 MariaDB**: saat menyisipkan/mengubah `t_transaksi`, baca `m_kategori_dana` di statement terpisah sebelum `INSERT`/`UPDATE` karena trigger saldo memodifikasi `m_kategori_dana`.
- **Zona waktu WIB**: pool koneksi disetel ke UTC (`SET time_zone = '+00:00'`, `utf8mb4`); setiap konversi tampilan tanggal/waktu ke WIB di SQL wajib memakai `CONVERT_TZ(..., '+00:00', '+07:00')`.
- **Privasi kolom internal**: `t_transaksi.keterangan` hanya untuk admin; dilarang mengeksposnya ke endpoint atau tampilan Laporan Keuangan Publik.
- **Script `lint` backend manual**: `backend/package.json` mencantumkan daftar file `node --check ...` secara eksplisit. Setiap kali menambah, mengganti nama, atau menghapus file `.js` di `backend/src/` atau `backend/test/`, wajib memperbarui daftar `lint` di `backend/package.json`.

## 6. Aturan Git, Aset Referensi & Verifikasi
- `main` adalah branch stabil. Pengembangan fitur baru dilakukan di branch terpisah dengan nama deskriptif (mis. `fitur/profil-masjid` atau `feat/...`).
- Dilarang melakukan `git commit`, `git push`, `git merge`, `git rebase`, membuat/mengonfigurasi remote, atau operasi Git destruktif secara otomatis. Pengguna adalah satu-satunya pihak yang memutuskan dan mengeksekusi commit serta push.
- Jangan mengubah atau menghapus direktori `design-references/` maupun `screenshots/`.
- Jangan pernah menulis atau memasukkan `.env`, password, secret, hash, token, kredensial, log, `node_modules`, atau hasil build ke repository maupun dokumentasi.
- Setelah perubahan kode, jalankan pemeriksaan lokal yang relevan — minimal `npm run lint`, `npm run test`, dan `npm run build` (serta `npm run db:check --workspace backend` bila menyentuh lapisan DB/konfigurasi) — lalu periksa `git status` dan `git diff`.
- Selalu laporkan hasil verifikasi, daftar file berubah/di-stage, batasan yang tersisa, dan saran pesan commit (bila relevan) dalam bahasa Indonesia.
- Perbarui `AGENTS.md` dan `docs/PROJECT_STATE.md` apabila arsitektur, route, endpoint, skema DB, atau aturan kerja berubah.
