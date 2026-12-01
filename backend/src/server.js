import app from './app.js'
import { checkDatabaseConnection, closeDefaultDatabasePool } from './config/database.js'
import { loadEnv } from './config/env.js'

const { port, host, apiBasePath } = loadEnv()

const server = app.listen(port, host, async (error) => {
  if (error) return
  console.log(`Backend berjalan di http://${host}:${port}${apiBasePath || '/'}`)

  try {
    const info = await checkDatabaseConnection()
    console.log(
      `Database MariaDB terhubung ke "${info?.db_name ?? '-'}" (tz: ${info?.session_tz ?? '-'}, charset: ${info?.conn_charset ?? '-'})`
    )
  } catch (dbError) {
    console.warn(`Peringatan koneksi database MariaDB: ${dbError.message}`)
  }
})

server.on('error', (error) => {
  console.error('Backend gagal dijalankan:', error.message)
  process.exitCode = 1
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await closeDefaultDatabasePool()
    server.close(() => process.exit(0))
    server.closeAllConnections()
  })
}
