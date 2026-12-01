import { getDefaultDatabasePool, toBool, withDatabaseTransaction } from '../config/database.js'
import { mapDbErrorToHttpError } from '../utils/financeMapping.js'
import { createHttpError } from '../utils/httpError.js'

const GROUP_DEFINITIONS = [
  { id: 'weekly', frekuensi: 'Mingguan', title: 'Mingguan', subtitle: 'Kegiatan Rutin Setiap Pekan' },
  { id: 'monthly', frekuensi: 'Bulanan', title: 'Bulanan', subtitle: 'Pengajian Rutin Selapanan' },
  { id: 'yearly', frekuensi: 'Tahunan', title: 'Tahunan / PHBI', subtitle: 'Peringatan Hari Besar Islam' },
]

const FREKUENSI_TO_GROUP_ID = new Map(GROUP_DEFINITIONS.map((g) => [g.frekuensi, g.id]))

const AGENDA_SECTION_DESCRIPTION =
  'Rangkaian kegiatan ibadah, kajian rutin, dan peringatan hari besar Islam yang diselenggarakan untuk memakmurkan masjid.'

function formatAdminAgendaItem(row) {
  return {
    id: String(row.id),
    name: row.nama_kegiatan,
    frequency: FREKUENSI_TO_GROUP_ID.get(row.frekuensi) ?? 'weekly',
    schedule: row.waktu_pelaksanaan,
    description: row.keterangan || '',
    order: Number(row.urutan ?? 0),
    active: toBool(row.aktif),
  }
}

function handleAgendaDbError(error) {
  if (error?.errno === 1062 || error?.code === 'ER_DUP_ENTRY') {
    return createHttpError(400, 'BAD_REQUEST', 'Agenda dengan nama dan frekuensi tersebut sudah terdaftar.')
  }
  return mapDbErrorToHttpError(error)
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

// Data access layer agenda kegiatan dari tabel m_agenda (MariaDB/MySQL).
export function createAgendaRepository(db = getDefaultDatabasePool()) {
  return {
    async findPublicAgenda() {
      const [rows] = await db.query(
        `SELECT id, nama_kegiatan, frekuensi, waktu_pelaksanaan, keterangan, urutan
         FROM m_agenda
         WHERE aktif = 1
         ORDER BY urutan ASC, id ASC`
      )

      const itemsByFrekuensi = new Map(GROUP_DEFINITIONS.map((group) => [group.frekuensi, []]))
      for (const row of rows) {
        const bucket = itemsByFrekuensi.get(row.frekuensi)
        if (!bucket) continue
        bucket.push({
          id: String(row.id),
          name: row.nama_kegiatan,
          schedule: row.waktu_pelaksanaan,
          ...(row.keterangan ? { description: row.keterangan } : {}),
        })
      }

      return {
        description: AGENDA_SECTION_DESCRIPTION,
        groups: GROUP_DEFINITIONS.map(({ id, title, subtitle, frekuensi }) => ({
          id,
          title,
          subtitle,
          items: itemsByFrekuensi.get(frekuensi) ?? [],
        })),
      }
    },

    async findAdminAgenda() {
      const [rows] = await db.query(
        `SELECT id, nama_kegiatan, frekuensi, waktu_pelaksanaan, keterangan, urutan, aktif
         FROM m_agenda
         ORDER BY urutan ASC, id ASC`
      )

      const itemsByFrekuensi = new Map(GROUP_DEFINITIONS.map((group) => [group.frekuensi, []]))
      for (const row of rows) {
        const bucket = itemsByFrekuensi.get(row.frekuensi)
        if (!bucket) continue
        bucket.push(formatAdminAgendaItem(row))
      }

      return {
        description: AGENDA_SECTION_DESCRIPTION,
        groups: GROUP_DEFINITIONS.map(({ id, title, subtitle, frekuensi }) => ({
          id,
          title,
          subtitle,
          items: itemsByFrekuensi.get(frekuensi) ?? [],
        })),
      }
    },

    async findAgendaById(id) {
      if (!/^\d+$/.test(String(id))) return null
      const [rows] = await db.query(
        `SELECT id, nama_kegiatan, frekuensi, waktu_pelaksanaan, keterangan, urutan, aktif
         FROM m_agenda
         WHERE id = ?
         LIMIT 1`,
        [Number(id)]
      )
      return rows[0] ? formatAdminAgendaItem(rows[0]) : null
    },

    async insertAgenda({ name, frekuensi, schedule, description, order, active }, auditUserId = null) {
      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [insertResult] = await conn.query(
              `INSERT INTO m_agenda (
                 nama_kegiatan, frekuensi, waktu_pelaksanaan, keterangan, urutan, aktif, created_by
               )
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [name, frekuensi, schedule, description || null, order, active ? 1 : 0, userId]
            )
            const [rows] = await conn.query(
              `SELECT id, nama_kegiatan, frekuensi, waktu_pelaksanaan, keterangan, urutan, aktif
               FROM m_agenda
               WHERE id = ?
               LIMIT 1`,
              [insertResult.insertId]
            )
            return formatAdminAgendaItem(rows[0])
          },
          userId
        )
      } catch (error) {
        throw handleAgendaDbError(error)
      }
    },

    async updateAgendaById(id, { name, frekuensi, schedule, description, order, active }, auditUserId = null) {
      if (!/^\d+$/.test(String(id))) return null
      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            await conn.query(
              `UPDATE m_agenda
               SET nama_kegiatan = ?,
                   frekuensi = ?,
                   waktu_pelaksanaan = ?,
                   keterangan = ?,
                   urutan = ?,
                   aktif = ?,
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = ?
               WHERE id = ?`,
              [name, frekuensi, schedule, description || null, order, active ? 1 : 0, userId, Number(id)]
            )
            const [rows] = await conn.query(
              `SELECT id, nama_kegiatan, frekuensi, waktu_pelaksanaan, keterangan, urutan, aktif
               FROM m_agenda
               WHERE id = ?
               LIMIT 1`,
              [Number(id)]
            )
            return rows[0] ? formatAdminAgendaItem(rows[0]) : null
          },
          userId
        )
      } catch (error) {
        throw handleAgendaDbError(error)
      }
    },

    async deleteAgendaById(id, auditUserId = null) {
      if (!/^\d+$/.test(String(id))) return false
      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [result] = await conn.query(`DELETE FROM m_agenda WHERE id = ?`, [Number(id)])
            return result.affectedRows > 0
          },
          userId
        )
      } catch (error) {
        throw handleAgendaDbError(error)
      }
    },
  }
}

export const defaultAgendaRepository = createAgendaRepository()

export function findPublicAgenda() {
  return defaultAgendaRepository.findPublicAgenda()
}
