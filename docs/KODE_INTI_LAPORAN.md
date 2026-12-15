# Kode Inti Sistem Keuangan Masjid Al-Hidayah

Sistem Keuangan Masjid Al-Hidayah dibangun dengan arsitektur *full-stack* tiga lapis yang memisahkan antarmuka pengguna berbasis **React 19 / Vite 8**, lapisan layanan API berbasis **Express 5 / Node.js 24 (ESM)**, dan basis data relasional **MariaDB 10.11**. Ketujuh potongan kode di bawah ini dipilih sebagai "jantung sistem" karena masing-masing mengawal titik paling kritis pada keandalan finansial, keamanan akses, serta pengalaman pengguna: integritas transaksi dan jejak audit di database, pencegahan pencatatan ganda saat verifikasi infaq, otomasi pesan WhatsApp, proteksi sesi *real-time* beserta pemetaan error trigger saldo, pemrosesan kanvas PNG kwitansi di bawah batas ukuran `< 100 KB`, pengindeksan pencarian laporan di sisi klien, dan pembangkitan saran uraian transaksi cepat.

---

## A. Sisi Backend

### 1. Manajemen Transaksi Atomik, Audit Pelaku (`@app_user_id`), & Advisory Lock MariaDB

- **Lokasi Berkas:** `backend/src/config/database.js` (baris `L115–L184`)
- **Fungsi & Peran dalam Sistem:**
  Fungsi pembungkus `withDatabaseTransaction` menjamin seluruh operasi tulis mutasi keuangan berjalan secara atomik (semua berhasil atau seluruhnya dibatalkan via `ROLLBACK`). Mekanisme ini menyelesaikan dua tantangan utama pada *connection pool* MariaDB: menyuntikkan variabel sesi `@app_user_id` agar *database trigger* audit dapat mencatat pelaku perubahan pada `t_activity_log` tanpa mencemari koneksi berikutnya di pool, serta menyediakan *advisory lock* (`GET_LOCK`/`RELEASE_LOCK`) sebelum transaksi dimulai guna mencegah benturan nomor urut kwitansi maupun kode referensi infaq saat permintaan masuk bersamaan. Pendekatan terpusat ini dipilih agar seluruh *repository* tidak mengulang logika pengelolaan transaksi, *cleanup* sesi, dan pelepasan kunci secara rawan kesalahan.
- **Potongan Kode Inti:**
  ```js
  export async function withDatabaseTransaction(pool, work, auditUserIdOrOptions = null, extraOptions = {}) {
    // ... normalisasi auditUserId, advisoryLockKey, dan advisoryLockTimeoutSec ...
    const conn = await pool.getConnection()
    let shouldDestroy = false
    let lockAcquired = false
    let transactionStarted = false

    try {
      if (advisoryLockKey) {
        const [lockRows] = await conn.query('SELECT GET_LOCK(?, ?) AS lock_acquired', [
          String(advisoryLockKey),
          Number(advisoryLockTimeoutSec),
        ])
        if (Number(lockRows?.[0]?.lock_acquired) !== 1) {
          throw createHttpError(
            503,
            'SERVICE_UNAVAILABLE',
            'Antrean penomoran sedang sibuk. Silakan coba sesaat lagi.'
          )
        }
        lockAcquired = true
      }

      await conn.beginTransaction()
      transactionStarted = true

      if (auditUserId !== null && auditUserId !== undefined) {
        await conn.query('SET @app_user_id = ?', [Number(auditUserId)])
      }

      const result = await work(conn)
      await conn.commit()
      transactionStarted = false
      return result
    } catch (error) {
      if (transactionStarted) {
        try {
          await conn.rollback()
        } catch {
          // Abaikan kegagalan rollback agar error utama tetap diteruskan.
        }
      }
      throw error
    } finally {
      try {
        await conn.query('SET @app_user_id = NULL')
      } catch {
        shouldDestroy = true
      }

      if (lockAcquired) {
        try {
          await conn.query('SELECT RELEASE_LOCK(?)', [String(advisoryLockKey)])
        } catch {
          shouldDestroy = true
        }
      }

      if (shouldDestroy && typeof conn.destroy === 'function') {
        conn.destroy()
      } else {
        conn.release()
      }
    }
  }
  ```
- **Poin Penjelasan Teknis:**
  - **Urutan penguncian sebelum `BEGIN` (`GET_LOCK`):** Pengambilan kunci serial dilakukan sebelum `conn.beginTransaction()` agar penomoran sekuensial (seperti `no_kwitansi` dan `kode_referensi`) tidak mengalami *race condition* atau *gap* akibat pembacaan bersamaan.
  - **Isolasi variabel sesi `@app_user_id` di blok `finally`:** Setiap selesai transaksi (baik `COMMIT` maupun `ROLLBACK`), variabel `@app_user_id` di-reset ke `NULL`; apabila reset gagal (misalnya koneksi putus), koneksi dihancurkan (`conn.destroy()`) alih-alih dikembalikan ke *pool* agar identitas admin sebelumnya tidak bocor ke permintaan lain.

---

### 2. Otomasi Verifikasi Konfirmasi Infaq Atomik (3 Tabel + Anti-Dobel)

- **Lokasi Berkas:** `backend/src/repositories/infaqConfirmationRepository.js` (baris `L225–L357`)
- **Fungsi & Peran dalam Sistem:**
  Metode `verifyConfirmationById` mengoordinasikan verifikasi konfirmasi infaq oleh admin dalam satu transaksi atomik yang menyentuh tiga tabel sekaligus: membaca dan mengunci baris `t_konfirmasi_infaq`, menyisipkan pemasukan kas ke `t_transaksi`, menerbitkan nomor kwitansi ke `t_kwitansi`, lalu memperbarui status verifikasi pada `t_konfirmasi_infaq`. Mekanisme ini mencegah pencatatan kas ganda maupun penerbitan kwitansi dobel apabila dua admin mengklik tombol verifikasi secara bersamaan, sekaligus menghindari galat MariaDB 1442 (*table mutation conflict*) dengan membaca `m_kategori_dana` pada kueri terpisah sebelum `INSERT` ke `t_transaksi` yang memiliki *trigger* pembaru saldo.
- **Potongan Kode Inti:**
  ```js
      async verifyConfirmationById(rawId, { verifiedAmount, categoryId, adminNote, buildVerifiedEntries }, auditUserId = null) {
        // ... validasi rawId numerik & resolveCategoryDbId(categoryId) ...
        try {
          const userId = await resolveUserId(db, auditUserId)
          return await withDatabaseTransaction(
            db,
            async (conn) => {
              const [lockRows] = await conn.query(
                `SELECT id, kode_referensi, nama_pemberi, nomor_whatsapp, nominal_dilaporkan, catatan, status,
                        DATE_FORMAT(CONVERT_TZ(created_at, '+00:00', '+07:00'), '%Y-%m-%d') AS created_date_wib
                 FROM t_konfirmasi_infaq
                 WHERE id = ?
                 FOR UPDATE`,
                [confirmationId]
              )
              const lockedRow = lockRows[0]
              if (!lockedRow) return null
              if (lockedRow.status === 'terverifikasi') {
                throw createHttpError(409, 'CONFLICT', 'Konfirmasi infaq ini sudah diverifikasi sebelumnya.')
              }

              // Baca m_kategori_dana di statement terpisah sebelum INSERT t_transaksi agar bebas error 1442 MariaDB.
              const [catRows] = await conn.query(
                `SELECT id, nama_kategori
                 FROM m_kategori_dana
                 WHERE id = ? AND aktif = 1
                 LIMIT 1`,
                [dbCategoryId]
              )
              if (!catRows[0]) {
                throw createHttpError(400, 'BAD_REQUEST', 'Kategori dana tidak ditemukan atau tidak aktif.')
              }

              // ... penyiapan txDate (WIB), entries, normalizedNotes, dan normalizedAdminNote ...
              const [txInsertResult] = await conn.query(
                `INSERT INTO t_transaksi (
                   kategori_dana_id, pengguna_id, jenis, nama_kategori, uraian, nominal, keterangan, tanggal, created_by
                 )
                 VALUES (?, ?, 'MASUK', ?, ?, ?, ?, ?, ?)`,
                [/* ... parameter pemasukan terverifikasi ... */]
              )
              // ... SELECT txRow berdasarkan txInsertResult.insertId ...

              const receipt = await insertReceiptInTransaction(conn, {
                transactionId: txRow.id,
                type: 'pemasukan',
                payer: entries.receiptPayer,
                purpose: entries.transactionDescription,
                method: entries.receiptMethod,
                amount: verifiedAmount,
                date: txDate,
                userId,
              })

              await conn.query(
                `UPDATE t_konfirmasi_infaq
                 SET status = 'terverifikasi',
                     nominal_terverifikasi = ?,
                     kategori_dana_id = ?,
                     transaksi_id = ?,
                     kwitansi_id = ?,
                     catatan_admin = ?,
                     verified_by = ?,
                     verified_at = CURRENT_TIMESTAMP,
                     updated_at = CURRENT_TIMESTAMP,
                     updated_by = ?
                 WHERE id = ?`,
                [/* ... referensi txRow.id, receipt.id, dan userId ... */]
              )
              // ... SELECT ulang konfirmasi & kembalikan ringkasan confirmation, transaction, dan receipt ...
            },
            userId,
            { advisoryLockKey: RECEIPT_NUMBER_LOCK_KEY }
          )
        } catch (error) {
          if (error?.isAppError) throw error
          if (error?.errno === 1062 || error?.code === 'ER_DUP_ENTRY') {
            throw createHttpError(409, 'CONFLICT', 'Konflik pencatatan verifikasi atau nomor kwitansi. Silakan coba ulang.')
          }
          throw mapDbErrorToHttpError(error)
        }
      },
  ```
- **Poin Penjelasan Teknis:**
  - **Pencegahan kondisi balap (*race condition*) via `FOR UPDATE` + `409 CONFLICT`:** Kueri `SELECT ... FOR UPDATE` mengunci baris konfirmasi target hingga transaksi selesai, sementara pemeriksaan `lockedRow.status === 'terverifikasi'` langsung memblokir verifikasi ulang dengan HTTP `409`.
  - **Kompatibilitas *trigger* saldo & penomoran kwitansi:** Pembacaan `m_kategori_dana` sebelum `INSERT INTO t_transaksi` mencegah konflik mutasi tabel ber-trigger (MariaDB error `1442`), sedangkan `RECEIPT_NUMBER_LOCK_KEY` menjamin pemanggilan `insertReceiptInTransaction` menghasilkan nomor seri kwitansi yang unik.

---

### 3. Otomasi Template & Normalisasi Tautan WhatsApp Dinamis

- **Lokasi Berkas:** `backend/src/utils/infaqWhatsapp.js` (baris `L160–L227`)
- **Fungsi & Peran dalam Sistem:**
  Fungsi `renderInfaqWhatsappMessage` dan `buildWhatsappUrl` mengotomatiskan penyusunan pesan WhatsApp konfirmasi infaq serta tautan `https://wa.me/...` dari template dinamis yang dapat diubah takmir pada pengaturan website. Mekanisme ini mengatasi risiko *placeholder* tidak tergantikan ("*bracket* bocor") saat takmir memodifikasi teks template dengan variasi istilah, menghilangkan baris catatan kosong secara rapi, serta menyisipkan informasi penting (kode referensi, tanggal, metode pembayaran, dan pengingat bukti transfer) jika terhapus dari template kustom.
- **Potongan Kode Inti:**
  ```js
  export function renderInfaqWhatsappMessage(
    template,
    {
      kodeReferensi = '',
      donorName = 'Hamba Allah',
      whatsappNumber = '',
      dateDisplay = getWibDateParts().displayDate,
      amount = 0,
      paymentMethod = 'Transfer Bank',
      note = '',
    } = {},
    { mode = 'confirmation' } = {}
  ) {
    // ... penentuan fallbackTemplate sesuai mode ('confirmation' | 'verified' | 'unverified') ...
    const source = typeof template === 'string' && template.trim() ? template.trim() : fallbackTemplate

    const hasCodePlaceholder = /\[(kode\s+referensi|kode)\]/i.test(source)
    const hasDatePlaceholder = /\[(tanggal\s+infaq|tanggal\s+donasi|tanggal)\]/i.test(source)
    const hasMethodPlaceholder = /\[(metode\s+pembayaran|metode)\]/i.test(source)

    const amountText = formatRupiahText(amount)
    const cleanNote = String(note ?? '').trim()

    let rendered = source
      .replace(/\[(kode\s+referensi|kode)\]/gi, kodeReferensi)
      .replace(/\[(nama\s+pemberi\s+infaq|nama\s+pemberi|nama\s+donatur|nama)\]/gi, donorName || 'Hamba Allah')
      .replace(/\[(nomor\s+whatsapp|no\.?\s*wa|nomor\s+wa)\]/gi, whatsappNumber || '-')
      .replace(/\[(tanggal\s+infaq|tanggal\s+donasi|tanggal)\]/gi, dateDisplay)
      .replace(/\[(nominal|jumlah)\]/gi, amountText)
      .replace(/\[(metode\s+pembayaran|metode)\]/gi, normalizeInfaqPaymentMethod(paymentMethod))

    if (cleanNote) {
      rendered = rendered.replace(/\[catatan\]/gi, cleanNote)
    } else {
      // Hapus baris yang semata memuat label Catatan kosong agar pesan tetap rapi.
      rendered = rendered
        .split('\n')
        .filter((line) => !/^\s*catatan\s*:\s*\[catatan\]\s*;?\s*$/i.test(line))
        .join('\n')
        .replace(/\[catatan\]/gi, '-')
    }

    if (mode === 'confirmation') {
      const missingLines = []
      if (!hasCodePlaceholder && kodeReferensi) missingLines.push(`Kode Referensi: ${kodeReferensi}`)
      if (!hasDatePlaceholder) missingLines.push(`Tanggal: ${dateDisplay}`)
      if (!hasMethodPlaceholder) missingLines.push(`Metode Pembayaran: ${normalizeInfaqPaymentMethod(paymentMethod)}`)
      if (missingLines.length) {
        rendered = insertBeforeClosing(rendered, missingLines)
      }
      if (!/bukti/i.test(rendered)) {
        rendered = `${rendered.trim()}\nMohon lampirkan bukti transfer/QRIS setelah mengirim pesan ini.`
      }
    }

    return rendered.replace(/\n{3,}/g, '\n\n').trim()
  }

  export function buildWhatsappUrl(normalizedPhone, message) {
    const phone = normalizeIndonesianWhatsapp(normalizedPhone)
    if (!phone) return null
    return `https://wa.me/${phone}?text=${encodeURIComponent(String(message || ''))}`
  }
  ```
- **Poin Penjelasan Teknis:**
  - **Substitusi multi-alias & pembersihan baris opsional:** Ekspresi reguler tidak peka huruf besar/kecil menerima variasi *placeholder* (misalnya `[Nominal]` maupun `[Jumlah]`), sedangkan baris `Catatan: [Catatan]` dihapus otomatis apabila jamaah tidak mengisi catatan.
  - **Pengaman kelengkapan & normalisasi nomor WA Indonesia:** Pada mode konfirmasi, kode referensi, tanggal, dan metode pembayaran disisipkan sebelum salam penutup bila belum tercantum di template; `buildWhatsappUrl` kemudian menormalisasi nomor tujuan lewat `normalizeIndonesianWhatsapp` (mengubah awalan `0`, `0062`, atau `8` menjadi format `^62[0-9]{7,13}$`) sebelum menyusun *query string* `wa.me` terenkode URL.

---

### 4. Proteksi Keamanan Sesi Real-Time & Pemetaan Trigger Saldo MariaDB

- **Lokasi Berkas:**
  - `backend/src/middlewares/requireAdminAuth.js` (baris `L11–L58`)
  - `backend/src/utils/financeMapping.js` (baris `L93–L128`)
- **Fungsi & Peran dalam Sistem:**
  Kedua komponen ini menjaga integritas otorisasi dan konsistensi aturan keuangan di batas antara aplikasi dan basis data. Middleware `requireAdminAuth` memvalidasi token sesi sekaligus mengecek status aktif dan *role* akun pengurus langsung ke MariaDB pada setiap permintaan sehingga akun yang baru dinonaktifkan atau diturunkan hak aksesnya langsung ditolak tanpa menunggu token kedaluwarsa. Sementara itu, `mapDbErrorToHttpError` menerjemahkan penolakan tingkat basis data—seperti *trigger* anti-saldo negatif (`errno 1644`, `sqlState '23514'`) dan `CHECK` *constraint* (`errno 4025`)—menjadi respons HTTP `400 BAD_REQUEST` yang informatif alih-alih galat server `500`.
- **Potongan Kode Inti:**
  *4a. Validasi sesi dan status aktif akun secara real-time (`requireAdminAuth.js`):*
  ```js
    return async function requireAdminAuth(req, _res, next) {
      try {
        const token = extractAdminToken(req)
        const user = token ? verifyAdminToken(token, authSecret) : null

        if (user) {
          if (typeof findAdminAccountById === 'function') {
            const account = await findAdminAccountById(user.id)
            if (!account) {
              next(
                createHttpError(
                  401,
                  'UNAUTHORIZED',
                  'Sesi login pengurus tidak valid atau telah berakhir. Silakan masuk kembali.'
                )
              )
              return
            }
            if (account.active === false) {
              next(createHttpError(403, 'FORBIDDEN', 'Akun pengurus sedang dinonaktifkan.'))
              return
            }
            req.adminUser = {
              id: String(account.id),
              name: account.name,
              email: account.email,
              role: account.role,
            }
          } else {
            req.adminUser = user
          }
          next()
          return
        }

        if (adminAuthRequired || req.path === '/auth/me') {
          next(createHttpError(401, 'UNAUTHORIZED', 'Sesi login pengurus tidak valid atau telah berakhir. Silakan masuk kembali.'))
          return
        }

        req.adminUser = null
        next()
      } catch (error) {
        next(error)
      }
    }
  ```

  *4b. Pemetaan error trigger dan constraint saldo MariaDB (`financeMapping.js`):*
  ```js
  export function mapDbErrorToHttpError(error) {
    if (error?.isAppError) return error

    const errno = error?.errno
    const sqlState = error?.sqlState
    const rawMessage =
      typeof error?.sqlMessage === 'string' && error.sqlMessage
        ? error.sqlMessage
        : typeof error?.message === 'string'
          ? error.message
          : ''

    // Error dari SIGNAL SQLSTATE pada trigger MariaDB (errno 1644).
    if (errno === 1644) {
      if (sqlState === '23514') {
        const msg = rawMessage.includes('Saldo kategori dana')
          ? rawMessage
          : 'Data melanggar batasan aturan database.'
        return createHttpError(400, 'BAD_REQUEST', msg)
      }
      if (sqlState === '23001') {
        return createHttpError(400, 'BAD_REQUEST', 'Operasi ditolak karena aturan integritas data.')
      }
      if (sqlState === '23502') {
        return createHttpError(400, 'BAD_REQUEST', rawMessage || 'Identitas pelaku aktivitas wajib tersedia.')
      }
    }

    // Pelanggaran CHECK constraint MariaDB (errno 4025).
    if (errno === 4025) {
      const msg = rawMessage.includes('Saldo kategori dana')
        ? rawMessage
        : 'Data melanggar batasan aturan database.'
      return createHttpError(400, 'BAD_REQUEST', msg)
    }
    // ... penanganan errno 1062 (duplikat) dan 1451/1452 (foreign key) ...
  ```
- **Poin Penjelasan Teknis:**
  - **Pencabutan akses instan (`requireAdminAuth`):** Pemeriksaan `findAdminAccountById(user.id)` menyegarkan `req.adminUser` dari basis data; apabila akun sudah tidak aktif (`account.active === false`), sistem segera mengembalikan HTTP `403 FORBIDDEN` meskipun tanda tangan JWT masih berlaku.
  - **Penjagaan aturan finansial dua lapis (`mapDbErrorToHttpError`):** Saat *trigger* saldo MariaDB menolak pengeluaran atau transfer yang menyebabkan saldo minus lewat `SIGNAL SQLSTATE '23514'` (`errno 1644`) maupun pelanggaran `CHECK` (`errno 4025`), pesan spesifik `"Saldo kategori dana..."` diteruskan sebagai HTTP `400` ke antarmuka admin.

---

## B. Sisi Frontend

### 5. Pipeline Ekspor Kwitansi PNG Transparan (`< 100 KB`) & Komposit Logo Deterministik

- **Lokasi Berkas:**
  - `frontend/src/services/adminReceiptExportService.js` (baris `L223–L255`)
  - `frontend/src/utils/pngCompressor.js` (baris `L11–L42` & `L87–L150`)
- **Fungsi & Peran dalam Sistem:**
  *Pipeline* ekspor ini mengubah elemen DOM kwitansi menjadi berkas gambar PNG berlatar sudut melengkung transparan (`radius: 20px`) dengan ukuran dijamin di bawah `100 KB` agar ringan dibagikan melalui WhatsApp. Untuk mengatasi inkonsistensi rendering `<img>` di dalam `<foreignObject>` SVG oleh pustaka `html-to-image` (logo hilang atau berbayang), logo masjid disembunyikan sementara saat rasterisasi DOM lalu dilukis ulang secara deterministik di atas kanvas hasil lewat `compositeExportImagesOntoCanvas`. Selanjutnya, `optimizeReceiptCanvasToPng` memotong sudut kanvas menjadi transparan (`alpha = 0`) dan menurunkan skala resolusi serta kedalaman warna RGB secara bertahap hingga target ukuran tercapai.
- **Potongan Kode Inti:**
  *5a. Komposit logo Canvas 2D presisi (`adminReceiptExportService.js`):*
  ```js
  export function compositeExportImagesOntoCanvas(targetCanvas, entries, sheetRect) {
    if (!entries?.length) return targetCanvas
    const ctx = targetCanvas.getContext('2d')
    if (!ctx) return targetCanvas

    const refWidth = sheetRect?.width > 0 ? sheetRect.width : EXPORT_SHEET_WIDTH
    const refHeight = sheetRect?.height > 0 ? sheetRect.height : targetCanvas.height
    const scaleX = targetCanvas.width / refWidth
    const scaleY = targetCanvas.height / refHeight

    ctx.save()
    ctx.imageSmoothingEnabled = true
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high'

    for (const entry of entries) {
      if (!entry.canvas || !(entry.box.width > 0 && entry.box.height > 0)) continue
      const contain = computeContainRect(
        entry.naturalWidth,
        entry.naturalHeight,
        entry.box.width,
        entry.box.height
      )
      if (!(contain.width > 0 && contain.height > 0)) continue
      const dx = (entry.box.x + contain.x) * scaleX
      const dy = (entry.box.y + contain.y) * scaleY
      const dw = contain.width * scaleX
      const dh = contain.height * scaleY
      ctx.drawImage(entry.canvas, dx, dy, dw, dh)
    }

    ctx.restore()
    return targetCanvas
  }
  ```

  *5b. Pemotongan sudut transparan & kompresi adaptif `< 100 KB` (`pngCompressor.js`):*
  ```js
  export function clipCanvasRoundedRect(sourceCanvas, radiusPx = 20, createCanvas = defaultCreateCanvas) {
    const width = sourceCanvas.width
    const height = sourceCanvas.height
    const target = createCanvas(width, height)
    const ctx = target.getContext('2d')
    const r = Math.max(0, Math.min(radiusPx, Math.floor(Math.min(width, height) / 2)))

    ctx.clearRect(0, 0, width, height)
    // ... jalur kurva sudut melengkung radius r (moveTo, lineTo, arcTo, closePath) ...
    ctx.fillStyle = '#000000'
    ctx.fill()

    ctx.globalCompositeOperation = 'source-in'
    ctx.drawImage(sourceCanvas, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    return target
  }

  export async function optimizeReceiptCanvasToPng(
    renderAtScale,
    {
      radius = 20,
      maxBytes = DEFAULT_MAX_RECEIPT_PNG_BYTES,
      signal,
      createCanvas = defaultCreateCanvas,
      canvasToBlob = defaultCanvasToPngBlob,
      scales = [1.25, 1.0, 0.85],
      quantizeLevels = [null, 48, 32, 24, 16],
    } = {}
  ) {
    let smallest = null

    for (const pixelRatio of scales) {
      signal?.throwIfAborted?.()
      let rawCanvas = null
      let clippedCanvas = null
      try {
        rawCanvas = await renderAtScale(pixelRatio)
        signal?.throwIfAborted?.()
        clippedCanvas = clipCanvasRoundedRect(rawCanvas, radius * pixelRatio, createCanvas)

        for (const levels of quantizeLevels) {
          // ... kuantisasi RGB jika levels !== null, konversi canvasToBlob, dan catat smallest ...
          if (blob.size < maxBytes) {
            return result
          }
        }
      } finally {
        releaseCanvas(clippedCanvas)
        releaseCanvas(rawCanvas)
      }
    }
    // ... kembalikan smallest jika < maxBytes, selain itu lempar error batas 100 KB ...
  }
  ```
- **Poin Penjelasan Teknis:**
  - **Proporsionalitas logo (`computeContainRect` + `scaleX`/`scaleY`):** Kotak lukis logo dihitung setara aturan CSS `object-fit: contain` lalu diskalakan terhadap rasio dimensi kanvas aktual agar logo selalu tajam dan tidak terdistorsi pada *pixelRatio* mana pun.
  - **Masking sudut via `source-in` & penghematan memori:** Operasi komposit `source-in` membuat piksel di luar kurva sudut benar-benar transparan, sementara loop kombinasi `scales` (`1.25`, `1.0`, `0.85`) × `quantizeLevels` (`null`, `48`, `32`, `24`, `16`) langsung berhenti begitu `blob.size < maxBytes` dan membebaskan buffer kanvas di blok `finally`.

---

### 6. Precomputed Search Index & Komposisi Filter Laporan (Zero Server Overhead)

- **Lokasi Berkas:** `frontend/src/utils/transactionSearch.js` (baris `L68–L101` & `L149–L167`)
- **Fungsi & Peran dalam Sistem:**
  Modul ini menyediakan mesin pencarian dan penyaringan transaksi laporan keuangan sepenuhnya di memori peramban (*zero server overhead*) agar ketikan pengguna terasa instan tanpa memicu kueri ulang ke API. `buildTransactionSearchIndex` memprakomputasi indeks teks ternormalisasi—mencakup uraian, catatan internal, nama pemberi infaq, label kategori, variasi format tanggal Indonesia/ISO, serta variasi nominal angka—sehingga `filterAndSearchTransactions` dapat memadukan filter rentang tanggal, jenis, kategori, pencarian kata kunci, dan pengurutan deterministik dalam satu lintasan ringan.
- **Potongan Kode Inti:**
  ```js
  export function compareTransactionsByDate(a, b, sortOrder = 'desc') {
    const dateDiff = String(a?.date || '').localeCompare(String(b?.date || ''))
    if (dateDiff !== 0) return sortOrder === 'asc' ? dateDiff : -dateDiff

    const aId = String(a?.id ?? '')
    const bId = String(b?.id ?? '')
    const bothNumeric = /^\d+$/.test(aId) && /^\d+$/.test(bId)
    const idDiff = bothNumeric ? Number(aId) - Number(bId) : aId.localeCompare(bId)
    return sortOrder === 'asc' ? idDiff : -idDiff
  }

  // Memprakomputasi indeks teks & nominal per transaksi (di-memoize di komponen agar pencarian tetap ringan).
  export function buildTransactionSearchIndex(transactions = [], categories = []) {
    const categoryMap = new Map(categories.map((item) => [item.id, item.label || '']))
    return transactions.map((transaction) => {
      const categoryLabel = categoryMap.get(transaction.categoryId) || ''
      const { amountDigits, amountText } = buildAmountTokens(transaction.amount)
      const searchText = normalizeSearchText([
        transaction.description,
        transaction.notes,
        transaction.personName,
        categoryLabel,
        buildDateTokens(transaction.date),
        amountText,
      ].filter(Boolean).join(' '))

      return {
        transaction,
        categoryId: transaction.categoryId,
        searchText,
        amountDigits,
      }
    })
  }

  // ... parseQueryTokens dan matchesSearchEntry untuk pencocokan multi-token & digit nominal ...

  // Komposisi filter berurutan: rentang tanggal & jenis -> filter kategori dulu -> search index pada subset -> sortir tanggal.
  export function filterAndSearchTransactions(
    indexedRows = [],
    { range = null, type = '', categoryId = '', query = '', sortOrder = 'desc' } = {}
  ) {
    const parsed = parseQueryTokens(query)
    const results = []

    for (const entry of indexedRows) {
      const trx = entry.transaction
      if (range && (trx.date < range.startDate || trx.date > range.endDate)) continue
      if (type && trx.type !== type) continue
      if (categoryId && entry.categoryId !== categoryId) continue
      if (parsed.normalized && !matchesSearchEntry(entry, parsed)) continue
      results.push(trx)
    }

    results.sort((a, b) => compareTransactionsByDate(a, b, sortOrder))
    return results
  }
  ```
- **Poin Penjelasan Teknis:**
  - **Indeks tanggal multi-format & nominal (`buildDateTokens` / `buildAmountTokens`):** Satu transaksi diindeks ke berbagai representasi tanggal (`YYYY-MM-DD`, `DD/MM/YYYY`, `14 Agustus 2026`, `agt`) dan variasi format rupiah (`117000`, `117.000`, `rp 117.000`), sehingga pengguna bebas mengetik format mana pun.
  - **Pengurutan deterministik dengan *tie-breaker* `id` (`compareTransactionsByDate`):** Apabila dua transaksi memiliki tanggal yang sama persis, perbandingan dilanjutkan ke `id` (numerik jika keduanya digit) agar urutan baris tabel dan hasil ekspor selalu stabil.

---

### 7. Otomasi Saran "Uraian Cepat" Berbasis Frekuensi & Keterbaruan

- **Lokasi Berkas:** `frontend/src/utils/quickTransactionPresets.js` (baris `L26–L102`)
- **Fungsi & Peran dalam Sistem:**
  Fungsi `getQuickDescriptionPresets` beserta pengelompok `aggregateDescriptionPresets` menghasilkan daftar *chip* "Uraian Cepat" pada formulir pencatatan dana admin secara otomatis dari histori transaksi nyata sesuai jenis (`pemasukan`/`pengeluaran`) dan kategori dana terpilih. Pendekatan berbasis jendela waktu 90 hari terakhir dengan *fallback* ke seluruh riwayat ini mempercepat entri transaksi berulang (seperti infaq Jumat atau tagihan rutin) tanpa perlu tabel master uraian tambahan di database, sekaligus menjaga daftar saran tetap relevan dengan kebiasaan pencatatan terbaru.
- **Potongan Kode Inti:**
  ```js
  function aggregateDescriptionPresets(items) {
    const groups = new Map()

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]
      const cleanLabel = normalizeQuickDescription(item?.description)
      if (!cleanLabel) continue
      const key = cleanLabel.toLowerCase()
      const date = typeof item?.date === 'string' && ISO_DATE_PATTERN.test(item.date) ? item.date : ''
      const existing = groups.get(key)
      // ... inisialisasi entri baru pada Map jika belum ada ...

      existing.count += 1
      // Simpan ejaan dari kemunculan tanggal terbaru (jika tanggal sama, utamakan kemunculan yang lebih awal pada daftar terbaru).
      if (date > existing.latestDate) {
        existing.latestDate = date
        existing.label = cleanLabel
        existing.latestIndex = index
      }
    }

    return [...groups.values()].sort((a, b) => (
      (b.count - a.count)
      || b.latestDate.localeCompare(a.latestDate)
      || a.latestIndex - b.latestIndex
      || a.label.localeCompare(b.label, 'id')
    ))
  }

  export function getQuickDescriptionPresets(
    transactions,
    {
      type,
      categoryId,
      referenceDate = getTodayWibIsoDate(),
      windowDays = 90,
      minUniqueForWindow = 5,
      limit = 6,
    } = {}
  ) {
    if (!Array.isArray(transactions) || !type || !categoryId || limit <= 0) {
      return []
    }

    const matching = transactions.filter(
      (item) => item && item.type === type && item.categoryId === categoryId && normalizeQuickDescription(item.description)
    )
    if (!matching.length) return []

    const refIso = ISO_DATE_PATTERN.test(String(referenceDate || '')) ? String(referenceDate) : getTodayWibIsoDate()
    const cutoffIso = subtractDaysIso(refIso, windowDays)
    const recentMatching = cutoffIso
      ? matching.filter((item) => typeof item.date === 'string' && item.date >= cutoffIso)
      : matching

    const recentGroups = aggregateDescriptionPresets(recentMatching)
    const chosen = recentGroups.length >= minUniqueForWindow
      ? recentGroups
      : aggregateDescriptionPresets(matching)

    return chosen.slice(0, limit).map(({ label, count, latestDate }) => ({
      label,
      count,
      latestDate,
    }))
  }
  ```
- **Poin Penjelasan Teknis:**
  - **Normalisasi ejaan & deduplikasi *case-insensitive*:** `normalizeQuickDescription` merapikan spasi ganda sebelum dikelompokkan berdasarkan `cleanLabel.toLowerCase()`, dan ejaan tampilan (`label`) selalu diperbarui mengikuti transaksi bertanggal paling baru (`date > existing.latestDate`).
  - **Strategi jendela 90 hari + *fallback* riwayat & komparator bertingkat:** Bila kandidat unik dalam 90 hari terakhir kurang dari `minUniqueForWindow` (`5`), sistem otomatis memperluas pengelompokan ke seluruh riwayat (`matching`) lalu mengurutkan berdasarkan frekuensi tertinggi (`b.count - a.count`) diikuti tanggal terbaru (`b.latestDate.localeCompare(a.latestDate)`).
