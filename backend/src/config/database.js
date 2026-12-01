import mysql from 'mysql2/promise'
import { createHttpError } from '../utils/httpError.js'
import { loadEnv } from './env.js'

export const SESSION_SET_NAMES_SQL = 'SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci'
export const SESSION_SET_TIMEZONE_SQL = "SET time_zone = '+00:00'"

// Menormalisasi nilai boolean dari MariaDB/MySQL (TINYINT(1) maupun ekspresi EXISTS/logika 0/1).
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
  const [rows] = await pool.query(
    'SELECT DATABASE() AS db_name, @@session.time_zone AS session_tz, @@character_set_connection AS conn_charset'
  )
  return rows?.[0] ?? null
}

// Menjalankan beberapa query baca pada satu koneksi pool agar tidak membuka banyak koneksi paralel.
export async function withDatabaseClient(db, work) {
  if (typeof db?.getConnection !== 'function') {
    return work(db)
  }
  const conn = await db.getConnection()
  try {
    return await work(conn)
  } finally {
    conn.release()
  }
}

function normalizeTransactionOptions(auditUserIdOrOptions, extraOptions = {}) {
  if (auditUserIdOrOptions && typeof auditUserIdOrOptions === 'object') {
    return {
      auditUserId: auditUserIdOrOptions.auditUserId ?? null,
      advisoryLockKey: auditUserIdOrOptions.advisoryLockKey ?? null,
      advisoryLockTimeoutSec: auditUserIdOrOptions.advisoryLockTimeoutSec ?? 10,
    }
  }
  return {
    auditUserId: auditUserIdOrOptions ?? null,
    advisoryLockKey: extraOptions?.advisoryLockKey ?? null,
    advisoryLockTimeoutSec: extraOptions?.advisoryLockTimeoutSec ?? 10,
  }
}

// Menjalankan beberapa query tulis dalam satu transaksi MariaDB.
// Mendukung pelaku audit (@app_user_id) dan advisoryLockKey (GET_LOCK sebelum BEGIN, RELEASE_LOCK di finally setelah COMMIT/ROLLBACK).
export async function withDatabaseTransaction(pool, work, auditUserIdOrOptions = null, extraOptions = {}) {
  const { auditUserId, advisoryLockKey, advisoryLockTimeoutSec } = normalizeTransactionOptions(
    auditUserIdOrOptions,
    extraOptions
  )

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
      // Jika reset session state gagal (mis. koneksi terputus), hancurkan koneksi agar tidak mencemari pool.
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

export async function closeDefaultDatabasePool() {
  if (!sharedPool) return
  const poolToClose = sharedPool
  sharedPool = null
  await poolToClose.end()
}
