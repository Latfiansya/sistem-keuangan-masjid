import {
  buildAdminSessionVersion,
  extractAdminToken,
  isMatchingSessionVersion,
  verifyAdminToken,
} from '../utils/adminAuth.js'
import { createHttpError } from '../utils/httpError.js'

// Middleware autentikasi admin: membaca Bearer token / cookie sesi, memeriksa revokasi logout (jti),
// mencocokkan status/role/versi kredensial terbaru di database, dan menegakkan akses bila wajib.
export function createRequireAdminAuth({
  adminAuthRequired = false,
  authSecret = '',
  findAdminAccountById = null,
  revocationStore = null,
} = {}) {
  return async function requireAdminAuth(req, _res, next) {
    try {
      const token = extractAdminToken(req)
      const user = token ? verifyAdminToken(token, authSecret) : null

      if (user) {
        if (!user.jti || revocationStore?.isRevoked(user.jti)) {
          next(
            createHttpError(
              401,
              'UNAUTHORIZED',
              'Sesi login pengurus tidak valid atau telah berakhir. Silakan masuk kembali.'
            )
          )
          return
        }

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
          if (account.passwordHash !== undefined) {
            const expectedVer = buildAdminSessionVersion(account.passwordHash, account.role, authSecret)
            if (!isMatchingSessionVersion(user.ver, expectedVer)) {
              next(
                createHttpError(
                  401,
                  'UNAUTHORIZED',
                  'Sesi login pengurus telah berakhir karena perubahan kredensial atau peran. Silakan masuk kembali.'
                )
              )
              return
            }
          }
          req.adminUser = {
            id: String(account.id),
            name: account.name,
            email: account.email,
            role: account.role,
          }
        } else {
          req.adminUser = {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
          }
        }
        next()
        return
      }

      if (adminAuthRequired || req.path === '/auth/me') {
        next(
          createHttpError(
            401,
            'UNAUTHORIZED',
            'Sesi login pengurus tidak valid atau telah berakhir. Silakan masuk kembali.'
          )
        )
        return
      }

      req.adminUser = null
      next()
    } catch (error) {
      next(error)
    }
  }
}
