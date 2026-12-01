import mysql from 'mysql2/promise'
import { loadEnv } from './env.js'

export const SESSION_SET_NAMES_SQL = 'SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci'
export const SESSION_SET_TIMEZONE_SQL = "SET time_zone = '+00:00'"

// Menormalisasi nilai boolean dari MariaDB/MySQL (TINYINT(1) maupun ekspresi EXISTS 0/1).
export function toBool(value) {
  return value === true || value === 1 || value === '1'
}

// Memetakan DB_SSLMODE ke opsi ssl mysql2.
// Untuk koneksi production yang mensyaratkan TLS, wajib pakai require, verify-ca, atau verify-full.
export function resolveSslConfig(sslmode) {
  const mode = String(sslmode || 'disable').trim().toLowerCase()
  if (mode === 'disable' || mode === 'prefer') return false
  if (mode === 'verify-full' || mode === 'verify-ca') return { rejectUnauthorized: true }
  if (mode === 'require' || mode === 'no-verify') return { rejectUnauthorized: false }
  return false
}

// Menginisialisasi charset dan zona waktu UTC secara terpisah pada setiap koneksi baru di pool.
export function configurePoolConnection(connection) {
  connection.query(SESSION_SET_NAMES_SQL, (error) => {
    if (error) {
      console.error('Gagal menyetel charset koneksi MariaDB:', error.message)
    }
  })
  connection.query(SESSION_SET_TIMEZONE_SQL, (error) => {
    if (error) {
      console.error('Gagal menyetel zona waktu UTC koneksi MariaDB:', error.message)
    }
  })
}

// Membuat pool koneksi MariaDB/MySQL dengan konfigurasi terpusat dari environment.
export function createDatabasePool(dbConfig = loadEnv().db) {
  const sslConfig = resolveSslConfig(dbConfig.sslmode)
  const poolOptions = {
    host: dbConfig.host,
    port: dbConfig.port,
    database: dbConfig.database,
    user: dbConfig.user,
    password: dbConfig.password,
    charset: 'utf8mb4',
    dateStrings: true,
    decimalNumbers: false,
    connectionLimit: dbConfig.connectionLimit ?? 6,
    waitForConnections: true,
    queueLimit: 0,
    connectTimeout: 15_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    multipleStatements: false,
    ...(sslConfig ? { ssl: sslConfig } : {}),
  }

  const pool = mysql.createPool(poolOptions)

  pool.pool.on('connection', configurePoolConnection)
  pool.pool.on('error', (error) => {
    console.error('Kesalahan koneksi pool MariaDB:', error.message)
  })

  return pool
}

let sharedPool = null

export function getDefaultDatabasePool() {
  if (!sharedPool) {
    sharedPool = createDatabasePool()
  }
  return sharedPool
}

export async function checkDatabaseConnection(pool = getDefaultDatabasePool()) {
  const result = await pool.query(
    'SELECT DATABASE() AS db_name, @@session.time_zone AS session_tz, @@character_set_connection AS conn_charset'
  )
  const rows = Array.isArray(result) ? result[0] : result?.rows
  return rows?.[0] ?? null
}

// Menjalankan beberapa query baca pada satu koneksi pool agar tidak membuka banyak koneksi paralel.
export async function withDatabaseClient(db, work) {
  if (typeof db?.getConnection === 'function') {
    const conn = await db.getConnection()
    try {
      return await work(conn)
    } finally {
      conn.release()
    }
  }
  // Fallback transisi Fase 1-2 untuk mock pool pg pada unit test repository lama; dihapus di Fase 3.
  if (typeof db?.connect === 'function') {
    const client = await db.connect()
    try {
      return await work(client)
    } finally {
      client.release()
    }
  }
  return work(db)
}

// Menjalankan beberapa query tulis dalam satu transaksi MariaDB (dengan pembersihan @app_user_id di finally).
export async function withDatabaseTransaction(pool, work, auditUserId = null) {
  // Fallback transisi Fase 1-2 untuk mock pool pg pada unit test repository lama; dihapus di Fase 3.
  if (typeof pool?.getConnection !== 'function' && typeof pool?.connect === 'function') {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      if (auditUserId !== null && auditUserId !== undefined) {
        await client.query("SELECT set_config('app.user_id', $1, true)", [String(auditUserId)])
      }
      const result = await work(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      try {
        await client.query('ROLLBACK')
      } catch {
        // Abaikan kegagalan rollback agar error utama tetap diteruskan.
      }
      throw error
    } finally {
      client.release()
    }
  }

  const conn = await pool.getConnection()
  let shouldDestroy = false

  try {
    await conn.beginTransaction()
    if (auditUserId !== null && auditUserId !== undefined) {
      await conn.query('SET @app_user_id = ?', [Number(auditUserId)])
    }
    const result = await work(conn)
    await conn.commit()
    return result
  } catch (error) {
    try {
      await conn.rollback()
    } catch {
      // Abaikan kegagalan rollback agar error utama tetap diteruskan.
    }
    throw error
  } finally {
    try {
      await conn.query('SET @app_user_id = NULL')
    } catch {
      // Jika reset session state gagal (mis. koneksi terputus), hancurkan koneksi agar tidak mencemari pool.
      shouldDestroy = true
    }

    if (shouldDestroy && typeof conn.destroy === 'function') {
      conn.destroy()
    } else {
      conn.release()
    }
  }
}

export async function closeDefaultDatabasePool() {
  if (!sharedPool) return
  const poolToClose = sharedPool
  sharedPool = null
  await poolToClose.end()
}
