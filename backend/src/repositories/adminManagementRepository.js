import { getDefaultDatabasePool, toBool, withDatabaseClient, withDatabaseTransaction } from '../config/database.js'
import { mapDbErrorToHttpError, resolveAuditPenggunaId } from '../utils/financeMapping.js'
import { createHttpError } from '../utils/httpError.js'

const ACCOUNT_SELECT = `
  SELECT id, nama, email, role, status,
         DATE_FORMAT(CONVERT_TZ(created_at, '+00:00', '+07:00'), '%Y-%m-%d') AS created_date
  FROM m_pengguna`

const REPORT_ACCESS_SELECT = `
  SELECT (kode_akses_laporan IS NOT NULL AND TRIM(kode_akses_laporan) <> '') AS has_code,
         laporan_publik_aktif,
         DATE_FORMAT(CONVERT_TZ(updated_at, '+00:00', '+07:00'), '%Y-%m-%d') AS changed_date,
         DATE_FORMAT(CONVERT_TZ(updated_at, '+00:00', '+07:00'), '%H:%i') AS changed_time,
         COALESCE(updated_by_nama, created_by_nama, 'Super Admin') AS changed_by
  FROM m_pengaturan_website
  WHERE id = 1
  LIMIT 1`

function buildInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'AD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function formatAccountRow(row) {
  return {
    id: String(row.id),
    initials: buildInitials(row.nama),
    name: row.nama,
    email: row.email,
    role: row.role,
    createdDate: row.created_date,
    active: row.status === 'Aktif',
  }
}

function handleAccountDbError(error) {
  if (error?.errno === 1062 || error?.code === 'ER_DUP_ENTRY') {
    return createHttpError(400, 'BAD_REQUEST', 'Email sudah terdaftar pada akun lain.')
  }
  // Mencakup seluruh FK ON DELETE RESTRICT ke m_pengguna, termasuk fk_t_konfirmasi_infaq_verified_by.
  if (error?.errno === 1451 || error?.code === 'ER_ROW_IS_REFERENCED_2') {
    return createHttpError(
      400,
      'BAD_REQUEST',
      'Akun ini sudah memiliki riwayat aktivitas atau transaksi sehingga tidak dapat dihapus. Nonaktifkan akun sebagai gantinya.'
    )
  }
  return mapDbErrorToHttpError(error)
}

function mapReportAccessRow(row) {
  if (!row) {
    return {
      active: false,
      publicReportEnabled: true,
      changedDate: null,
      changedTime: null,
      changedBy: null,
    }
  }

  return {
    active: toBool(row.has_code),
    publicReportEnabled:
      row.laporan_publik_aktif === null || row.laporan_publik_aktif === undefined
        ? true
        : toBool(row.laporan_publik_aktif),
    changedDate: row.changed_date,
    changedTime: row.changed_time,
    changedBy: row.changed_by,
  }
}

async function resolveUserId(db, auditUserId) {
  return auditUserId !== null && auditUserId !== undefined
    ? Number(auditUserId)
    : await resolveAuditPenggunaId(db)
}

const LOG_TYPE_LABELS = {
  Tambah: { type: 'add', label: 'Tambah data' },
  Edit: { type: 'edit', label: 'Edit data' },
  Hapus: { type: 'delete', label: 'Hapus data' },
}

// Data access layer untuk akun pengurus, status kode akses laporan, dan activity log dari MariaDB.
export function createAdminManagementRepository(db = getDefaultDatabasePool()) {
  return {
    async findUserForLoginByEmail(email) {
      // Kolom email menggunakan kolasi utf8mb4_unicode_ci sehingga pencarian langsung sudah case-insensitive & memanfaatkan index unik.
      const [rows] = await db.query(
        `SELECT id, nama, email, password, role, status
         FROM m_pengguna
         WHERE email = ?
         LIMIT 1`,
        [email]
      )
      return rows[0] ?? null
    },

    async findAccounts() {
      const [rows] = await db.query(`${ACCOUNT_SELECT} ORDER BY id ASC`)
      return rows.map(formatAccountRow)
    },

    async findAccountById(id) {
      if (!/^\d+$/.test(String(id))) return null
      const [rows] = await db.query(`${ACCOUNT_SELECT} WHERE id = ? LIMIT 1`, [Number(id)])
      return rows[0] ? formatAccountRow(rows[0]) : null
    },

    // Khusus verifikasi sesi autentikasi (memuat hash password untuk mencocokkan klaim versi JWT; tidak pernah diekspos ke API).
    async findAccountAuthStateById(id) {
      if (!/^\d+$/.test(String(id))) return null
      const [rows] = await db.query(
        `SELECT id, nama, email, password, role, status
         FROM m_pengguna
         WHERE id = ?
         LIMIT 1`,
        [Number(id)]
      )
      const row = rows[0]
      if (!row) return null
      return {
        id: String(row.id),
        name: row.nama,
        email: row.email,
        role: row.role,
        active: row.status === 'Aktif',
        passwordHash: row.password,
      }
    },

    async insertAccount({ name, email, passwordHash, role, active }, auditUserId = null) {
      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [insertResult] = await conn.query(
              `INSERT INTO m_pengguna (
                 nama, email, password, role, status, created_by
               )
               VALUES (?, ?, ?, ?, ?, ?)`,
              [name, email, passwordHash, role, active ? 'Aktif' : 'Nonaktif', userId]
            )
            const [rows] = await conn.query(`${ACCOUNT_SELECT} WHERE id = ? LIMIT 1`, [
              insertResult.insertId,
            ])
            return formatAccountRow(rows[0])
          },
          userId
        )
      } catch (error) {
        throw handleAccountDbError(error)
      }
    },

    async updateAccountById(id, { name, email, passwordHash, role, active }, auditUserId = null) {
      if (!/^\d+$/.test(String(id))) return null
      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [updateResult] = await conn.query(
              `UPDATE m_pengguna
               SET nama = ?,
                   email = ?,
                   password = COALESCE(?, password),
                   role = ?,
                   status = ?,
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = ?
               WHERE id = ?`,
              [name, email, passwordHash || null, role, active ? 'Aktif' : 'Nonaktif', userId, Number(id)]
            )
            if (updateResult.affectedRows === 0) return null

            const [rows] = await conn.query(`${ACCOUNT_SELECT} WHERE id = ? LIMIT 1`, [Number(id)])
            return rows[0] ? formatAccountRow(rows[0]) : null
          },
          userId
        )
      } catch (error) {
        throw handleAccountDbError(error)
      }
    },

    async updateAccountStatusById(id, active, auditUserId = null) {
      if (!/^\d+$/.test(String(id))) return null
      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [updateResult] = await conn.query(
              `UPDATE m_pengguna
               SET status = ?,
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = ?
               WHERE id = ?`,
              [active ? 'Aktif' : 'Nonaktif', userId, Number(id)]
            )
            if (updateResult.affectedRows === 0) return null

            const [rows] = await conn.query(`${ACCOUNT_SELECT} WHERE id = ? LIMIT 1`, [Number(id)])
            return rows[0] ? formatAccountRow(rows[0]) : null
          },
          userId
        )
      } catch (error) {
        throw handleAccountDbError(error)
      }
    },

    async deleteAccountById(id, auditUserId = null) {
      if (!/^\d+$/.test(String(id))) return false
      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [result] = await conn.query(`DELETE FROM m_pengguna WHERE id = ?`, [Number(id)])
            return result.affectedRows > 0
          },
          userId
        )
      } catch (error) {
        throw handleAccountDbError(error)
      }
    },

    async findReportAccessStatus() {
      const [rows] = await db.query(REPORT_ACCESS_SELECT)
      return mapReportAccessRow(rows[0])
    },

    async saveReportAccessCode({ codeHash, publicReportEnabled }, auditUserId = null) {
      try {
        const userId = await resolveUserId(db, auditUserId)
        const nextPublicFlag =
          typeof publicReportEnabled === 'boolean' ? (publicReportEnabled ? 1 : 0) : null

        return await withDatabaseTransaction(
          db,
          async (conn) => {
            await conn.query(
              `INSERT INTO m_pengaturan_website (
                 id, kode_akses_laporan, laporan_publik_aktif, created_by
               )
               VALUES (1, ?, COALESCE(?, 1), ?)
               ON DUPLICATE KEY UPDATE
                 kode_akses_laporan = VALUES(kode_akses_laporan),
                 laporan_publik_aktif = COALESCE(?, laporan_publik_aktif),
                 updated_at = CURRENT_TIMESTAMP,
                 updated_by = ?`,
              [codeHash, nextPublicFlag, userId, nextPublicFlag, userId]
            )

            const [rows] = await conn.query(REPORT_ACCESS_SELECT)
            return mapReportAccessRow(rows[0])
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async findActivityLogs({ admin, type, date, moduleName, query, limit = 200 } = {}) {
      const whereParts = []
      const params = []

      if (admin) {
        params.push(admin)
        whereParts.push('p.nama = ?')
      }
      if (date) {
        params.push(date)
        whereParts.push("DATE_FORMAT(CONVERT_TZ(l.waktu, '+00:00', '+07:00'), '%Y-%m-%d') = ?")
      }
      if (moduleName) {
        params.push(moduleName)
        whereParts.push('l.modul = ?')
      }
      if (type) {
        const dbJenis = type === 'add' ? 'Tambah' : type === 'edit' ? 'Edit' : type === 'delete' ? 'Hapus' : type
        params.push(dbJenis)
        whereParts.push('l.jenis_aktivitas = ?')
      }
      if (query) {
        const likeTerm = `%${query}%`
        params.push(likeTerm, likeTerm)
        whereParts.push('(p.nama LIKE ? OR l.deskripsi LIKE ?)')
      }

      const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : ''
      params.push(limit)

      const { logsRows, totalRows } = await withDatabaseClient(db, async (conn) => {
        const [logsResult] = await conn.query(
          `SELECT l.id,
                  DATE_FORMAT(CONVERT_TZ(l.waktu, '+00:00', '+07:00'), '%Y-%m-%d') AS date,
                  DATE_FORMAT(CONVERT_TZ(l.waktu, '+00:00', '+07:00'), '%H:%i') AS time,
                  p.nama AS admin,
                  l.modul AS module,
                  l.jenis_aktivitas AS db_type,
                  l.deskripsi AS title
           FROM t_activity_log l
           JOIN m_pengguna p ON p.id = l.pengguna_id
           ${whereSql}
           ORDER BY l.waktu DESC, l.id DESC
           LIMIT ?`,
          params
        )
        const [totalResult] = await conn.query(`SELECT COUNT(*) AS total_count FROM t_activity_log`)
        return { logsRows: logsResult, totalRows: totalResult }
      })

      const activities = logsRows.map((row) => {
        const mappedType = LOG_TYPE_LABELS[row.db_type] ?? {
          type: String(row.db_type || '').toLowerCase(),
          label: row.db_type,
        }
        return {
          id: String(row.id),
          date: row.date,
          time: row.time,
          admin: row.admin,
          type: mappedType.type,
          typeLabel: mappedType.label,
          module: row.module,
          title: row.title,
          details: [],
        }
      })

      return {
        activities,
        totalCount: Number(totalRows[0]?.total_count ?? activities.length),
      }
    },
  }
}

export const defaultAdminManagementRepository = createAdminManagementRepository()
