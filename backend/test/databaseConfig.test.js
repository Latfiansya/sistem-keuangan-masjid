import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp } from '../src/app.js'
import {
  SESSION_SET_NAMES_SQL,
  SESSION_SET_TIMEZONE_SQL,
  checkDatabaseConnection,
  configurePoolConnection,
  createDatabasePool,
  resolveSslConfig,
  toBool,
  withDatabaseClient,
  withDatabaseTransaction,
} from '../src/config/database.js'
import { loadEnv } from '../src/config/env.js'
import {
  mapCategoryApiId,
  mapDbErrorToHttpError,
  resolveCategoryColor,
  resolveCategoryDbId,
  toRupiahInteger,
} from '../src/utils/financeMapping.js'
import { createTestRepositories } from './helpers/testRepositories.js'

test('loadEnv memparsing konfigurasi default MariaDB/MySQL tanpa kewajiban DB_SCHEMA', () => {
  const config = loadEnv({})

  assert.equal(config.db.connection, 'mysql')
  assert.equal(config.db.host, '127.0.0.1')
  assert.equal(config.db.port, 3306)
  assert.equal(config.db.database, 'keu_masjid')
  assert.equal(config.db.user, 'root')
  assert.equal(config.db.password, '')
  assert.equal(config.db.connectionLimit, 6)
  assert.equal(config.db.sslmode, 'disable')
  assert.equal('schema' in config.db, false)
})

test('loadEnv memparsing DATABASE_URL mysql:// dan parameter DB_* MariaDB dengan aman', () => {
  const fromUrl = loadEnv({
    DATABASE_URL: 'mysql://keu_app:pass%40rahasia@10.0.0.5:3307/keu_masjid_prod?sslmode=require',
    DB_CONNECTION_LIMIT: '8',
  })

  assert.equal(fromUrl.db.host, '10.0.0.5')
  assert.equal(fromUrl.db.port, 3307)
  assert.equal(fromUrl.db.database, 'keu_masjid_prod')
  assert.equal(fromUrl.db.user, 'keu_app')
  assert.equal(fromUrl.db.password, 'pass@rahasia')
  assert.equal(fromUrl.db.connectionLimit, 8)
  assert.equal(fromUrl.db.sslmode, 'require')

  const fromVars = loadEnv({
    DB_CONNECTION: 'mysql',
    DB_HOST: 'localhost',
    DB_PORT: '3306',
    DB_NAME: 'u123_keu_masjid',
    DB_USER: 'u123_app',
    DB_PASSWORD: 'secret',
    DB_CONNECTION_LIMIT: '5',
  })

  assert.equal(fromVars.db.database, 'u123_keu_masjid')
  assert.equal(fromVars.db.user, 'u123_app')
  assert.equal(fromVars.db.password, 'secret')
  assert.equal(fromVars.db.connectionLimit, 5)

  assert.throws(
    () => loadEnv({ DATABASE_URL: 'postgresql://user:pass@localhost:5432/keu_masjid' }),
    /mysql:\/\/ atau mariadb:\/\//
  )
  assert.throws(() => loadEnv({ DB_CONNECTION_LIMIT: '0' }), /DB_CONNECTION_LIMIT/)
  assert.throws(() => loadEnv({ DB_CONNECTION_LIMIT: '51' }), /DB_CONNECTION_LIMIT/)
})

test('toBool menormalisasi nilai boolean MariaDB (TINYINT(1) dan EXISTS 0/1) dengan konsisten', () => {
  assert.equal(toBool(true), true)
  assert.equal(toBool(1), true)
  assert.equal(toBool('1'), true)

  assert.equal(toBool(false), false)
  assert.equal(toBool(0), false)
  assert.equal(toBool('0'), false)
  assert.equal(toBool(null), false)
  assert.equal(toBool(undefined), false)
  assert.equal(toBool(''), false)
  assert.equal(toBool('true'), false)
})

test('financeMapping memetakan ID kategori, nominal Rupiah, dan error MariaDB/mysql2 dengan konsisten', () => {
  assert.equal(mapCategoryApiId(1), 'mosque')
  assert.equal(mapCategoryApiId(2), 'maintenance')
  assert.equal(mapCategoryApiId(3), 'friday')
  assert.equal(mapCategoryApiId(4), '4')

  assert.equal(resolveCategoryDbId('mosque'), 1)
  assert.equal(resolveCategoryDbId('maintenance'), 2)
  assert.equal(resolveCategoryDbId('friday'), 3)
  assert.equal(resolveCategoryDbId('12'), 12)
  assert.equal(resolveCategoryDbId('bukan-id'), null)

  assert.equal(resolveCategoryColor(1, 'Kas Masjid'), 'green')
  assert.equal(resolveCategoryColor(2, 'Kotak Pembangunan & Pemeliharaan'), 'orange')
  assert.equal(resolveCategoryColor(3, "Kotak Jum'at Berkah"), 'blue')

  assert.equal(toRupiahInteger('12868200.00'), 12868200)

  const saldoErr = mapDbErrorToHttpError({
    errno: 1644,
    sqlState: '23514',
    sqlMessage: 'Saldo kategori dana "Kas Masjid" tidak mencukupi (kurang Rp 50.000).',
  })
  assert.equal(saldoErr.status, 400)
  assert.equal(saldoErr.code, 'BAD_REQUEST')
  assert.match(saldoErr.message, /Saldo kategori dana/)

  const logErr = mapDbErrorToHttpError({
    errno: 1644,
    sqlState: '23001',
    sqlMessage: 'Activity log bersifat permanen: data tidak boleh diubah atau dihapus.',
  })
  assert.equal(logErr.status, 400)
  assert.match(logErr.message, /integritas data/)

  const actorErr = mapDbErrorToHttpError({
    errno: 1644,
    sqlState: '23502',
    sqlMessage: 'Activity log butuh pelaku: jalankan SET @app_user_id = <id pengguna> lebih dulu.',
  })
  assert.equal(actorErr.status, 400)
  assert.match(actorErr.message, /Activity log butuh pelaku/)

  const checkErr = mapDbErrorToHttpError({
    errno: 4025,
    sqlState: '23000',
    sqlMessage: 'CONSTRAINT `ck_t_transaksi_nominal` failed for `keu_masjid`.`t_transaksi`',
  })
  assert.equal(checkErr.status, 400)
  assert.match(checkErr.message, /aturan database/)

  const dupErr = mapDbErrorToHttpError({ errno: 1062, code: 'ER_DUP_ENTRY' })
  assert.equal(dupErr.status, 400)
  assert.match(dupErr.message, /nilai unik/)

  const fkParentErr = mapDbErrorToHttpError({ errno: 1451, code: 'ER_ROW_IS_REFERENCED_2' })
  assert.equal(fkParentErr.status, 400)
  assert.match(fkParentErr.message, /berelasi/)

  const fkChildErr = mapDbErrorToHttpError({ errno: 1452, code: 'ER_NO_REFERENCED_ROW_2' })
  assert.equal(fkChildErr.status, 400)
  assert.match(fkChildErr.message, /referensi tidak ditemukan/)
})

test('createDatabasePool mengonfigurasi opsi MariaDB ramah RAM dan inisialisasi koneksi utf8mb4 + UTC terpisah', async () => {
  const pool = createDatabasePool(
    loadEnv({
      DATABASE_URL: 'mysql://keu_app:pass_rahasia@10.0.0.5:3306/keu_masjid',
      DB_CONNECTION_LIMIT: '6',
    }).db
  )

  try {
    assert.equal(pool.pool.config.connectionLimit, 6)
    assert.equal(pool.pool.config.connectionConfig.charsetNumber, 45)
    assert.equal(pool.pool.config.connectionConfig.dateStrings, true)
    assert.equal(pool.pool.config.connectionConfig.decimalNumbers, false)
    assert.equal(pool.pool.config.connectionConfig.multipleStatements, false)
    assert.equal(pool.pool.config.connectionConfig.connectTimeout, 15_000)
    assert.equal(pool.pool.config.connectionConfig.enableKeepAlive, true)
    assert.ok(pool.pool.listenerCount('connection') >= 1)
  } finally {
    await pool.end()
  }

  const initQueries = []
  configurePoolConnection({
    query(sql, cb) {
      initQueries.push(sql)
      cb(null)
    },
  })
  assert.deepEqual(initQueries, [SESSION_SET_NAMES_SQL, SESSION_SET_TIMEZONE_SQL])
})

test('checkDatabaseConnection, withDatabaseClient, dan withDatabaseTransaction menjaga isolasi @app_user_id di pool', async () => {
  const checkQueries = []
  const fakeCheckPool = {
    async query(sql) {
      checkQueries.push(sql)
      return [[{ db_name: 'keu_masjid', session_tz: '+00:00', conn_charset: 'utf8mb4' }], []]
    },
  }
  const info = await checkDatabaseConnection(fakeCheckPool)
  assert.deepEqual(info, {
    db_name: 'keu_masjid',
    session_tz: '+00:00',
    conn_charset: 'utf8mb4',
  })
  assert.match(checkQueries[0], /SELECT DATABASE\(\) AS db_name/)
  assert.match(checkQueries[0], /@@session\.time_zone AS session_tz/)
  assert.match(checkQueries[0], /@@character_set_connection AS conn_charset/)

  // withDatabaseClient selalu memanggil release meski work gagal
  let getConnCalls = 0
  let clientReleaseCalls = 0
  const fakeClientPool = {
    async getConnection() {
      getConnCalls += 1
      return {
        async query() {
          return [[], []]
        },
        release() {
          clientReleaseCalls += 1
        },
      }
    },
  }
  await assert.rejects(
    withDatabaseClient(fakeClientPool, async (conn) => {
      await conn.query('SELECT 1')
      throw new Error('simulasi gagal client')
    }),
    /simulasi gagal client/
  )
  assert.equal(getConnCalls, 1)
  assert.equal(clientReleaseCalls, 1)

  // withDatabaseTransaction jalur sukses: beginTransaction -> SET @app_user_id -> work -> commit -> SET NULL -> release
  const successEvents = []
  const fakeTxPoolSuccess = {
    async getConnection() {
      return {
        async beginTransaction() {
          successEvents.push('BEGIN')
        },
        async query(sql, params) {
          successEvents.push({ sql, params })
          return [[{ ok: 1 }], []]
        },
        async commit() {
          successEvents.push('COMMIT')
        },
        async rollback() {
          successEvents.push('ROLLBACK')
        },
        release() {
          successEvents.push('RELEASE')
        },
      }
    },
  }
  const txResult = await withDatabaseTransaction(
    fakeTxPoolSuccess,
    async (conn) => {
      await conn.query('INSERT INTO dummy VALUES (?)', ['x'])
      return 'done'
    },
    7
  )
  assert.equal(txResult, 'done')
  assert.deepEqual(successEvents, [
    'BEGIN',
    { sql: 'SET @app_user_id = ?', params: [7] },
    { sql: 'INSERT INTO dummy VALUES (?)', params: ['x'] },
    'COMMIT',
    { sql: 'SET @app_user_id = NULL', params: undefined },
    'RELEASE',
  ])

  // withDatabaseTransaction jalur gagal: rollback -> tetap SET @app_user_id = NULL -> release
  const failEvents = []
  const fakeTxPoolFail = {
    async getConnection() {
      return {
        async beginTransaction() {
          failEvents.push('BEGIN')
        },
        async query(sql, params) {
          failEvents.push({ sql, params })
          return [[], []]
        },
        async commit() {
          failEvents.push('COMMIT')
        },
        async rollback() {
          failEvents.push('ROLLBACK')
        },
        release() {
          failEvents.push('RELEASE')
        },
      }
    },
  }
  await assert.rejects(
    withDatabaseTransaction(
      fakeTxPoolFail,
      async () => {
        throw new Error('simulasi error tx')
      },
      9
    ),
    /simulasi error tx/
  )
  assert.deepEqual(failEvents, [
    'BEGIN',
    { sql: 'SET @app_user_id = ?', params: [9] },
    'ROLLBACK',
    { sql: 'SET @app_user_id = NULL', params: undefined },
    'RELEASE',
  ])

  // withDatabaseTransaction dengan advisoryLockKey: GET_LOCK sebelum BEGIN, RELEASE_LOCK di finally setelah COMMIT
  const lockSuccessEvents = []
  const fakeLockPoolSuccess = {
    async getConnection() {
      return {
        async beginTransaction() {
          lockSuccessEvents.push('BEGIN')
        },
        async query(sql, params) {
          lockSuccessEvents.push({ sql, params })
          if (sql.includes('GET_LOCK')) {
            return [[{ lock_acquired: 1 }], []]
          }
          return [[{ ok: 1 }], []]
        },
        async commit() {
          lockSuccessEvents.push('COMMIT')
        },
        async rollback() {
          lockSuccessEvents.push('ROLLBACK')
        },
        release() {
          lockSuccessEvents.push('RELEASE')
        },
      }
    },
  }
  const lockedResult = await withDatabaseTransaction(
    fakeLockPoolSuccess,
    async (conn) => {
      await conn.query('INSERT INTO t_kwitansi VALUES (?)', ['KW-01'])
      return 'locked-ok'
    },
    3,
    { advisoryLockKey: 't_kwitansi.no_kwitansi', advisoryLockTimeoutSec: 10 }
  )
  assert.equal(lockedResult, 'locked-ok')
  assert.deepEqual(lockSuccessEvents, [
    { sql: 'SELECT GET_LOCK(?, ?) AS lock_acquired', params: ['t_kwitansi.no_kwitansi', 10] },
    'BEGIN',
    { sql: 'SET @app_user_id = ?', params: [3] },
    { sql: 'INSERT INTO t_kwitansi VALUES (?)', params: ['KW-01'] },
    'COMMIT',
    { sql: 'SET @app_user_id = NULL', params: undefined },
    { sql: 'SELECT RELEASE_LOCK(?)', params: ['t_kwitansi.no_kwitansi'] },
    'RELEASE',
  ])

  // withDatabaseTransaction gagal memperoleh GET_LOCK (timeout -> 0) harus melempar 503 tanpa BEGIN/RELEASE_LOCK
  const lockBusyEvents = []
  const fakeLockPoolBusy = {
    async getConnection() {
      return {
        async beginTransaction() {
          lockBusyEvents.push('BEGIN')
        },
        async query(sql, params) {
          lockBusyEvents.push({ sql, params })
          if (sql.includes('GET_LOCK')) {
            return [[{ lock_acquired: 0 }], []]
          }
          return [[], []]
        },
        async commit() {
          lockBusyEvents.push('COMMIT')
        },
        async rollback() {
          lockBusyEvents.push('ROLLBACK')
        },
        release() {
          lockBusyEvents.push('RELEASE')
        },
      }
    },
  }
  await assert.rejects(
    withDatabaseTransaction(
      fakeLockPoolBusy,
      async () => 'never-runs',
      3,
      { advisoryLockKey: 't_kwitansi.no_kwitansi', advisoryLockTimeoutSec: 5 }
    ),
    (err) => err?.status === 503 && err?.code === 'SERVICE_UNAVAILABLE'
  )
  assert.deepEqual(lockBusyEvents, [
    { sql: 'SELECT GET_LOCK(?, ?) AS lock_acquired', params: ['t_kwitansi.no_kwitansi', 5] },
    { sql: 'SET @app_user_id = NULL', params: undefined },
    'RELEASE',
  ])
})

test('GET /api/health/db melaporkan status koneksi pool MariaDB secara aman', async () => {
  const healthyPool = {
    async query() {
      return [[{ db_name: 'keu_masjid', session_tz: '+00:00', conn_charset: 'utf8mb4' }], []]
    },
  }
  const okApp = createApp({ dbPool: healthyPool, repositories: createTestRepositories() })
  const okServer = await new Promise((resolve) => {
    const s = okApp.listen(0, '127.0.0.1', () => resolve(s))
  })

  try {
    const res = await fetch(`http://127.0.0.1:${okServer.address().port}/api/health/db`)
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.deepEqual(body, {
      success: true,
      data: {
        status: 'ok',
        database: 'keu_masjid',
        timezone: '+00:00',
        charset: 'utf8mb4',
      },
    })
  } finally {
    await new Promise((resolve) => okServer.close(resolve))
  }

  const brokenPool = {
    async query() {
      throw new Error('ECONNREFUSED secret password')
    },
  }
  const failApp = createApp({ dbPool: brokenPool, repositories: createTestRepositories() })
  const failServer = await new Promise((resolve) => {
    const s = failApp.listen(0, '127.0.0.1', () => resolve(s))
  })

  try {
    const res = await fetch(`http://127.0.0.1:${failServer.address().port}/api/health/db`)
    assert.equal(res.status, 503)
    const body = await res.json()
    assert.equal(body.success, false)
    assert.equal(body.error.code, 'SERVICE_UNAVAILABLE')
    assert.doesNotMatch(body.error.message, /secret|password/i)
  } finally {
    await new Promise((resolve) => failServer.close(resolve))
  }
})

test('DB_SSLMODE dan resolveSslConfig menangani mode SSL secara eksplisit', () => {
  assert.equal(resolveSslConfig('disable'), false)
  assert.equal(resolveSslConfig('prefer'), false)
  assert.deepEqual(resolveSslConfig('require'), { rejectUnauthorized: false })
  assert.deepEqual(resolveSslConfig('no-verify'), { rejectUnauthorized: false })
  assert.deepEqual(resolveSslConfig('verify-ca'), { rejectUnauthorized: true })
  assert.deepEqual(resolveSslConfig('verify-full'), { rejectUnauthorized: true })
  assert.equal(loadEnv({ DB_SSLMODE: 'require' }).db.sslmode, 'require')
  assert.equal(loadEnv({ DB_SSLMODE: 'verify-full' }).db.sslmode, 'verify-full')
  assert.throws(() => loadEnv({ DB_SSLMODE: 'tidak-dikenal' }), /DB_SSLMODE/)
})
