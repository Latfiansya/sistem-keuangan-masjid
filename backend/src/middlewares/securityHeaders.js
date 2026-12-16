const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function normalizeOrigin(value) {
  return String(value ?? '').trim().replace(/\/+$/, '')
}

// Middleware penonaktifan cache untuk endpoint sensitif (sesi, panel admin, laporan keuangan).
export function noStoreMiddleware(_req, res, next) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  res.setHeader('Pragma', 'no-cache')
  res.setHeader('Expires', '0')
  next()
}

// Middleware header keamanan dasar, CORS terkonfigurasi, dan verifikasi Origin untuk request mutasi.
export function createSecurityMiddleware({ corsOrigins = [], nodeEnv = 'development' } = {}) {
  const allowedOriginSet = new Set(corsOrigins.map(normalizeOrigin).filter(Boolean))

  return function securityMiddleware(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site')
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if (nodeEnv === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    }

    const rawOrigin = req.headers?.origin
    const hasOriginHeader = rawOrigin !== undefined
    const origin = typeof rawOrigin === 'string' ? normalizeOrigin(rawOrigin) : ''
    const isAllowedOrigin = Boolean(origin) && origin !== 'null' && allowedOriginSet.has(origin)

    // Defense-in-depth CSRF: tolak request mutasi bila header Origin hadir namun di luar allowlist (termasuk Origin: null).
    if (MUTATION_METHODS.has(req.method) && hasOriginHeader && !isAllowedOrigin) {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Origin permintaan tidak diizinkan.' },
      })
      return
    }

    if (isAllowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Credentials', 'true')
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization')

      if (req.method === 'OPTIONS') {
        res.status(204).end()
        return
      }
    }

    next()
  }
}
