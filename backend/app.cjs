const fs = require('node:fs')
const path = require('node:path')

const envPath = path.join(__dirname, '.env')
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath)
}

import('./src/server.js').catch((error) => {
  console.error('Gagal memuat src/server.js:', error)
  process.exit(1)
})
