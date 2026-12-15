# Addendum Tugas Migrasi Database — Kolom `keterangan` pada `keu_masjid.t_transaksi`

Dokumen ini adalah **addendum terpisah** dari [DATABASE_TASK_FINAL_REVISION.md](file:///Users/nobody79/Project/sistem-keuangan-masjid/docs/DATABASE_TASK_FINAL_REVISION.md) (yang telah dieksekusi oleh tim Database). Jangan memodifikasi hasil migrasi sebelumnya; jalankan hanya tambahan 1 kolom dan pembaruan view di bawah ini.

---

## 1. Latar Belakang & Keputusan Arsitektur

- Berdasarkan audit skema aktual PostgreSQL dev (`keu_masjid.t_transaksi`), saat ini hanya tersedia 14 kolom (`id`, `kategori_dana_id`, `pengguna_id`, `jenis`, `nama_kategori`, `uraian`, `nominal`, `tanggal`, `created_at`, `updated_at`, `created_by`, `created_by_nama`, `updated_by`, `updated_by_nama`).
- Pengurus membutuhkan satu kolom catatan tambahan (**`keterangan`**) untuk mencatat informasi internal transaksi (mis. nomor nota toko, detail transfer internal, atau catatan verifikasi bendahara) yang terpisah dari judul ringkas `uraian` (`varchar(255)`).
- **Sifat Privasi & Ruang Lingkup:**
  - Kolom `keterangan` bersifat **opsional (`NULL`)** dan **internal khusus admin** — **TIDAK PERNAH** ditampilkan maupun dikirim pada API atau halaman Laporan Keuangan Publik (`/api/public/finance/report` dan `/laporan-keuangan`).
  - **TIDAK PERLU** menambahkan kolom `nama_donatur`, `nama_penerima`, maupun `tampilkan_nama_publik` pada `keu_masjid.t_transaksi` (bila nama pihak perlu ditampilkan di laporan publik, pengurus cukup menuliskannya pada kolom `uraian`; sedangkan nama pihak untuk dokumen kwitansi sudah tersimpan di `keu_masjid.t_kwitansi.telah_terima_dari`).

---

## 2. Spesifikasi Migrasi SQL (Idempoten)

Jalankan skrip berikut pada schema `keu_masjid`:

```sql
BEGIN;

-- 1. Tambah 1 kolom opsional internal admin pada t_transaksi
ALTER TABLE keu_masjid.t_transaksi
  ADD COLUMN IF NOT EXISTS keterangan text NULL;

COMMENT ON COLUMN keu_masjid.t_transaksi.keterangan IS
  'Catatan internal opsional khusus admin/takmir; tidak ditampilkan pada laporan keuangan publik.';

-- 2. Perbarui view v_transaksi_lengkap agar mengekspos kolom keterangan untuk query admin
-- Catatan: tambahkan kolom baru di posisi akhir agar kompatibel dengan CREATE OR REPLACE VIEW PostgreSQL.
CREATE OR REPLACE VIEW keu_masjid.v_transaksi_lengkap AS
SELECT
  t.id,
  t.tanggal,
  t.jenis,
  t.kategori_dana_id,
  kd.nama_kategori AS kategori_dana,
  t.nominal,
  t.uraian,
  p.nama AS dicatat_oleh,
  (kw.id IS NOT NULL) AS punya_kwitansi,
  kw.no_kwitansi,
  t.created_at,
  t.updated_at,
  t.keterangan
FROM keu_masjid.t_transaksi t
JOIN keu_masjid.m_kategori_dana kd ON kd.id = t.kategori_dana_id
JOIN keu_masjid.m_pengguna p ON p.id = t.pengguna_id
LEFT JOIN keu_masjid.t_kwitansi kw
  ON kw.transaksi_id = t.id
  AND kw.dibatalkan_at IS NULL;

COMMIT;
```

### Catatan Keamanan Migrasi
- Tidak ada `NOT NULL` maupun default berat sehingga `ALTER TABLE ... ADD COLUMN IF NOT EXISTS keterangan text NULL` berjalan instan (*metadata-only* di PostgreSQL) dan tidak memengaruhi baris transaksi eksisting.
- Tidak mengubah trigger audit, *foreign key*, maupun *constraint* pada `t_transaksi` dan `t_kwitansi`.
- Penambahan `t.keterangan` di posisi terakhir `SELECT` pada `v_transaksi_lengkap` menjaga kompatibilitas penuh `CREATE OR REPLACE VIEW` tanpa perlu `DROP VIEW`.

---

## 3. Query Verifikasi Pasca-Migrasi

Jalankan kueri berikut setelah migrasi untuk memastikan kolom dan view sudah aktif dengan benar:

```sql
-- 1. Pastikan kolom keterangan bertipe text dan nullable ada pada t_transaksi
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'keu_masjid'
  AND table_name = 't_transaksi'
  AND column_name = 'keterangan';

-- 2. Pastikan v_transaksi_lengkap mengekspos kolom keterangan
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'keu_masjid'
  AND table_name = 'v_transaksi_lengkap'
ORDER BY ordinal_position;

-- 3. Uji pembacaan 5 baris terakhir dari view tanpa error
SELECT id, tanggal, jenis, uraian, keterangan
FROM keu_masjid.v_transaksi_lengkap
ORDER BY tanggal DESC, id DESC
LIMIT 5;
```

---

## 4. Rencana Aktivasi di Backend & Frontend Setelah Migrasi Selesai

Setelah tim Database mengonfirmasi migrasi di atas sudah diterapkan:
1. Backend (`adminFinanceRepository.js`): membaca & menyimpan kolom `keterangan` (`notes`) pada `INSERT`, `UPDATE`, `findTransactionById`, dan `queryFinanceReport` (tetap **tidak** mengeksposnya di `financeReportRepository.js` publik).
2. Frontend (`AdminTransactionFields.jsx`): menampilkan kembali input `Keterangan` pada mode API. Layer `transactionSearch.js`, Detail Transaksi (`AdminTransactionPage.jsx`), dan validasi `adminTransactionService.js` sudah siap mendukung `notes` secara otomatis.
