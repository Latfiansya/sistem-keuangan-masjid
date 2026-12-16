import { createHttpError } from '../utils/httpError.js'

export function createRateLimiter({ windowMs = 60_000, maxAttempts = 10 } = {}) {
  const attempts = new Map()

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now()
    const key = req.ip || req.socket?.remoteAddress || 'unknown'

    if (attempts.size > 5000) {
      for (const [entryKey, record] of attempts.entries()) {
        if (record.resetAt <= now) attempts.delete(entryKey)
      }
    }

    const current = attempts.get(key)
    if (!current || current.resetAt <= now) {
      attempts.set(key, { count: 1, resetAt: now + windowMs })
      return next()
    }

    if (current.count >= maxAttempts) {
      const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000))
      res.set('Retry-After', String(retryAfterSeconds))
      return next(
        createHttpError(
          429,
          'TOO_MANY_REQUESTS',
          'Terlalu banyak percobaan. Silakan coba lagi beberapa saat lagi.',
        ),
      )
    }

    current.count += 1
    return next()
  }
}

// Penguncian sementara per email di memori (0 DDL) untuk menahan brute force lintas IP pada login admin.
export function createAccountLockout({
  maxFailures = 5,
  lockDurationMs = 15 * 60 * 1000,
  failureWindowMs = 15 * 60 * 1000,
  maxEntries = 5000,
} = {}) {
  const records = new Map()

  function normalizeKey(email) {
    return String(email ?? '').trim().toLowerCase()
  }

  function prune(now = Date.now()) {
    for (const [key, entry] of records.entries()) {
      const lockExpired = !entry.lockedUntil || entry.lockedUntil <= now
      const windowExpired = !entry.resetAt || entry.resetAt <= now
      if (lockExpired && windowExpired) {
        records.delete(key)
      }
    }
    while (records.size > maxEntries) {
      const oldestKey = records.keys().next().value
      if (oldestKey === undefined) break
      records.delete(oldestKey)
    }
  }

  return {
    getLockStatus(email, now = Date.now()) {
      const key = normalizeKey(email)
      if (!key) return { locked: false, retryAfterSeconds: 0 }
      const entry = records.get(key)
      if (!entry || !entry.lockedUntil) return { locked: false, retryAfterSeconds: 0 }
      if (entry.lockedUntil <= now) {
        records.delete(key)
        return { locked: false, retryAfterSeconds: 0 }
      }
      return {
        locked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
      }
    },

    recordFailure(email, now = Date.now()) {
      const key = normalizeKey(email)
      if (!key) return { locked: false, retryAfterSeconds: 0 }
      if (records.size >= maxEntries) prune(now)

      const existing = records.get(key)
      if (existing?.lockedUntil && existing.lockedUntil > now) {
        return {
          locked: true,
          retryAfterSeconds: Math.max(1, Math.ceil((existing.lockedUntil - now) / 1000)),
        }
      }

      const nextCount = existing && existing.resetAt > now ? existing.count + 1 : 1
      if (nextCount >= maxFailures) {
        const lockedUntil = now + lockDurationMs
        records.set(key, { count: 0, resetAt: lockedUntil, lockedUntil })
        return {
          locked: true,
          retryAfterSeconds: Math.max(1, Math.ceil(lockDurationMs / 1000)),
        }
      }

      records.set(key, { count: nextCount, resetAt: now + failureWindowMs, lockedUntil: 0 })
      return { locked: false, retryAfterSeconds: 0 }
    },

    reset(email) {
      const key = normalizeKey(email)
      if (key) records.delete(key)
    },

    prune,
  }
}

