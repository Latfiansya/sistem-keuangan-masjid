import { getDefaultDatabasePool, withDatabaseTransaction } from '../config/database.js'
import { mapDbErrorToHttpError } from '../utils/financeMapping.js'
import { createHttpError } from '../utils/httpError.js'

// Pemetaan target unggah ke kolom tabel yang menyimpannya (konstanta, bukan input pengguna).
// Skema mengikuti docs/sql/2026-11-23-gambar-di-kolom.sql.
export const FILE_TARGETS = {
  'masjid-photo': { table: 'm_profil_masjid', pathColumn: 'foto_path', contentColumn: 'foto_isi', mimeColumn: 'foto_mime', maxBytes: 5 * 1024 * 1024 },
  logo: { table: 'm_profil_masjid', pathColumn: 'logo_path', contentColumn: 'logo_isi', mimeColumn: 'logo_mime', maxBytes: 2 * 1024 * 1024 },
  qris: { table: 'm_pengaturan_website', pathColumn: 'qris_path', contentColumn: 'qris_isi', mimeColumn: 'qris_mime', maxBytes: 2 * 1024 * 1024 },
}

export const PUBLIC_FILE_PREFIX = '/api/public/files/'

// URL publik berbasis hash isi: berubah setiap gambar diganti sehingga aman di-cache lama.
export function buildPublicFilePath(target, sha256) {
  return `${PUBLIC_FILE_PREFIX}${target}/${sha256}`
}

function getTarget(target) {
  const definition = FILE_TARGETS[target]
  if (!definition) throw new Error(`Target unggah tidak dikenal: ${target}`)
  return definition
}

async function resolveAuditUserId(db, auditUserId) {
  if (auditUserId !== null && auditUserId !== undefined) {
    return Number(auditUserId)
  }
  const [activeRows] = await db.query(
    `SELECT id FROM m_pengguna WHERE status = 'Aktif' ORDER BY id ASC LIMIT 1`
  )
  if (activeRows[0]?.id) return Number(activeRows[0].id)

  const [fallbackRows] = await db.query(`SELECT id FROM m_pengguna ORDER BY id ASC LIMIT 1`)
  if (fallbackRows[0]?.id) return Number(fallbackRows[0].id)

  throw createHttpError(
    503,
    'SERVICE_UNAVAILABLE',
    'Akun pencatat pada m_pengguna belum tersedia di database.'
  )
}

// Data access layer berkas gambar website yang disimpan pada kolom *_isi tabel profil/pengaturan (MariaDB/MySQL).
export function createFileRepository(db = getDefaultDatabasePool()) {
  return {
    // Isi biner hanya dibaca di sini; hanya dikembalikan bila URL yang diminta adalah URL gambar terkini.
    async findByTargetAndHash(target, sha256) {
      const { table, pathColumn, contentColumn, mimeColumn } = getTarget(target)
      const [rows] = await db.query(
        `SELECT ${contentColumn} AS content, ${mimeColumn} AS mime_type
         FROM ${table}
         WHERE id = 1 AND ${pathColumn} = ? AND ${contentColumn} IS NOT NULL
         LIMIT 1`,
        [buildPublicFilePath(target, sha256)]
      )
      const row = rows[0]
      return row ? { mimeType: row.mime_type, size: row.content.length, sha256, content: row.content } : null
    },

    async saveForTarget(target, { mimeType, content, sha256 }, auditUserId = null) {
      const { table, pathColumn, contentColumn, mimeColumn } = getTarget(target)
      const path = buildPublicFilePath(target, sha256)
      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [result] = await conn.query(
              `UPDATE ${table}
               SET ${pathColumn} = ?, ${contentColumn} = ?, ${mimeColumn} = ?,
                   updated_at = CURRENT_TIMESTAMP, updated_by = ?
               WHERE id = 1`,
              [path, content, mimeType, userId]
            )
            if (result.affectedRows === 0) {
              throw createHttpError(409, 'CONFLICT', 'Data profil/pengaturan website belum tersedia. Simpan data utamanya terlebih dahulu.')
            }
            return { path, mimeType, size: content.length }
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async removeForTarget(target, auditUserId = null) {
      const { table, pathColumn, contentColumn, mimeColumn } = getTarget(target)
      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            await conn.query(
              `UPDATE ${table}
               SET ${pathColumn} = NULL, ${contentColumn} = NULL, ${mimeColumn} = NULL,
                   updated_at = CURRENT_TIMESTAMP, updated_by = ?
               WHERE id = 1`,
              [userId]
            )
            return { path: null }
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },
  }
}

export const defaultFileRepository = createFileRepository()
