import { checkDatabaseConnection, getDefaultDatabasePool } from '../config/database.js'
import { createHttpError } from '../utils/httpError.js'

// untuk pemeriksaan kesehatan layanan API.
export function getHealth(_req, res) {
  res.json({ success: true, data: { status: 'ok' } })
}

export function createHealthController(
  dbPool = getDefaultDatabasePool(),
  { nodeEnv = 'development' } = {}
) {
  return {
    getHealth,
    async getDatabaseHealth(_req, res, next) {
      try {
        const info = await checkDatabaseConnection(dbPool)
        if (nodeEnv === 'production') {
          res.json({ success: true, data: { status: 'ok' } })
          return
        }
        res.json({
          success: true,
          data: {
            status: 'ok',
            database: info?.db_name ?? null,
            timezone: info?.session_tz ?? null,
            charset: info?.conn_charset ?? null,
          },
        })
      } catch {
        next(
          createHttpError(
            503,
            'SERVICE_UNAVAILABLE',
            'Database MariaDB belum dapat dihubungi.'
          )
        )
      }
    },
  }
}
