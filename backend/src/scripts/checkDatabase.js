import {
  checkDatabaseConnection,
  closeDefaultDatabasePool,
  getDefaultDatabasePool,
  withDatabaseClient,
  withDatabaseTransaction,
} from '../config/database.js'
import { loadEnv } from '../config/env.js'

// Skrip baca-saja (read-only) untuk memastikan backend terhubung ke MariaDB/MySQL
// dengan charset utf8mb4, zona waktu sesi UTC (+00:00), dan isolasi @app_user_id di pool.
async function main() {
  const { db } = loadEnv()
  console.log(
    `Menguji koneksi MariaDB ke ${db.host}:${db.port}/${db.database} (connectionLimit: ${db.connectionLimit}, sslmode: ${db.sslmode})...`
  )

  try {
    const pool = getDefaultDatabasePool()
    const info = await checkDatabaseConnection(pool)
    console.log(
      `[OK] Terhubung ke database "${info?.db_name ?? '-'}" (session_tz: ${info?.session_tz ?? '-'}, conn_charset: ${info?.conn_charset ?? '-'}).`
    )

    if (info?.session_tz !== '+00:00') {
      throw new Error(`Zona waktu sesi diharapkan '+00:00', tetapi diterima '${info?.session_tz}'.`)
    }
    if (!String(info?.conn_charset || '').toLowerCase().startsWith('utf8mb4')) {
      throw new Error(`Charset koneksi diharapkan utf8mb4, tetapi diterima '${info?.conn_charset}'.`)
    }

    const summary = await withDatabaseClient(pool, async (conn) => {
      const [serverRows] = await conn.query(
        `SELECT VERSION() AS server_version,
                @@character_set_database AS db_charset,
                @@collation_database AS db_collation,
                @@max_allowed_packet AS max_allowed_packet`
      )
      const [tableRows] = await conn.query(
        `SELECT table_type AS table_type, COUNT(*) AS total
         FROM information_schema.tables
         WHERE table_schema = DATABASE()
         GROUP BY table_type`
      )
      const [triggerRows] = await conn.query(
        `SELECT COUNT(*) AS total
         FROM information_schema.triggers
         WHERE trigger_schema = DATABASE()`
      )
      const [routineRows] = await conn.query(
        `SELECT COUNT(*) AS total
         FROM information_schema.routines
         WHERE routine_schema = DATABASE()`
      )
      return {
        server: serverRows[0] ?? {},
        tables: tableRows,
        triggerCount: Number(triggerRows[0]?.total ?? 0),
        routineCount: Number(routineRows[0]?.total ?? 0),
      }
    })

    // Uji baca-saja withDatabaseTransaction untuk memastikan @app_user_id aktif di transaksi lalu kembali NULL.
    const txAuditCheck = await withDatabaseTransaction(
      pool,
      async (conn) => {
        const [rows] = await conn.query('SELECT @app_user_id AS audit_user_id')
        return rows[0]?.audit_user_id ?? null
      },
      1
    )
    const [afterTxRows] = await pool.query('SELECT @app_user_id AS audit_user_id')
    const afterTxAudit = afterTxRows[0]?.audit_user_id ?? null

    if (Number(txAuditCheck) !== 1 || afterTxAudit !== null) {
      throw new Error(
        `Isolasi @app_user_id tidak sesuai (di transaksi: ${txAuditCheck}, setelah transaksi: ${afterTxAudit}).`
      )
    }

    const countsByType = new Map(summary.tables.map((row) => [row.table_type, Number(row.total ?? 0)]))
    console.log('\nRingkasan pemeriksaan koneksi MariaDB (mode baca-saja):')
    console.log(`- Versi server           : ${summary.server.server_version ?? '-'}`)
    console.log(`- Charset/Collation DB   : ${summary.server.db_charset ?? '-'} / ${summary.server.db_collation ?? '-'}`)
    console.log(`- max_allowed_packet     : ${Number(summary.server.max_allowed_packet ?? 0).toLocaleString('id-ID')} byte`)
    console.log(`- Tabel (BASE TABLE)     : ${countsByType.get('BASE TABLE') ?? 0}`)
    console.log(`- View                   : ${countsByType.get('VIEW') ?? 0}`)
    console.log(`- Trigger                : ${summary.triggerCount}`)
    console.log(`- Routine (Function/Proc): ${summary.routineCount}`)
    console.log(`- Isolasi @app_user_id   : OK (dalam transaksi=${txAuditCheck}, sesudah transaksi=NULL)`)
    console.log('\n[SUKSES] Pengujian konfigurasi & koneksi MariaDB berhasil tanpa error!')
  } catch (error) {
    console.error(`\n[GAGAL] Tidak dapat terhubung atau memverifikasi MariaDB: ${error.message}`)
    process.exitCode = 1
  } finally {
    await closeDefaultDatabasePool()
  }
}

await main()
