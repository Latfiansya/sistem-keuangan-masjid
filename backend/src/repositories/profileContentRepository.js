import { getDefaultDatabasePool, toBool, withDatabaseTransaction } from '../config/database.js'
import { mapDbErrorToHttpError } from '../utils/financeMapping.js'
import { createHttpError } from '../utils/httpError.js'
import { encodeOfficerNote, parseOfficerNote } from '../utils/officerCardStyle.js'

// Pemetaan bagian konten profil ke tabel dan kolom MariaDB (konstanta, bukan input pengguna).
export const PROFILE_CONTENT_SECTIONS = {
  missions: {
    table: 'm_misi_masjid',
    columns: { text: 'isi', order: 'urutan' },
  },
  programs: {
    table: 'm_program_masjid',
    columns: { title: 'judul', description: 'deskripsi', order: 'urutan', active: 'aktif' },
  },
  history: {
    table: 'm_sejarah_masjid',
    columns: {
      year: 'tahun',
      era: 'label_era',
      placeName: 'nama_tempat',
      title: 'judul',
      description: 'deskripsi',
      order: 'urutan',
    },
  },
  officers: {
    table: 'm_pengurus',
    columns: { name: 'nama', role: 'jabatan', note: 'keterangan', order: 'urutan', active: 'aktif' },
  },
}

const NUMERIC_FIELDS = new Set(['year', 'order'])

function getSection(section) {
  const definition = PROFILE_CONTENT_SECTIONS[section]
  if (!definition) throw new Error(`Bagian konten profil tidak dikenal: ${section}`)
  return definition
}

function formatRow(section, row) {
  const item = { id: String(row.id) }
  for (const [field, column] of Object.entries(getSection(section).columns)) {
    const value = row[column]
    if (field === 'active') item[field] = toBool(value)
    else if (NUMERIC_FIELDS.has(field)) item[field] = Number(value ?? 0)
    else if (section === 'officers' && field === 'note') {
      const parsed = parseOfficerNote(value)
      item.note = parsed.note
      item.cardStyle = parsed.cardStyle
    } else item[field] = value ?? ''
  }
  return item
}

function serializeFieldValue(section, field, values) {
  const value = values[field]
  if (field === 'active') return value ? 1 : 0
  if (section === 'officers' && field === 'note') {
    return encodeOfficerNote(values.note, values.cardStyle)
  }
  return value
}

function selectColumns(section) {
  return ['id', ...Object.values(getSection(section).columns)].join(', ')
}

function isValidId(id) {
  return /^\d+$/.test(String(id))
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

// Data access layer misi, program, sejarah, dan pengurus masjid di MariaDB/MySQL.
export function createProfileContentRepository(db = getDefaultDatabasePool()) {
  return {
    async findAll() {
      const sections = Object.keys(PROFILE_CONTENT_SECTIONS)
      const results = await Promise.all(
        sections.map((section) =>
          db.query(
            `SELECT ${selectColumns(section)}
             FROM ${getSection(section).table}
             ORDER BY urutan ASC, id ASC`
          )
        )
      )
      return Object.fromEntries(
        sections.map((section, index) => [section, results[index][0].map((row) => formatRow(section, row))])
      )
    },

    async findById(section, id) {
      if (!isValidId(id)) return null
      const [rows] = await db.query(
        `SELECT ${selectColumns(section)}
         FROM ${getSection(section).table}
         WHERE id = ?
         LIMIT 1`,
        [Number(id)]
      )
      return rows[0] ? formatRow(section, rows[0]) : null
    },

    async insert(section, values, auditUserId = null) {
      const { table, columns } = getSection(section)
      const fields = Object.keys(columns)
      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const columnList = [...fields.map((field) => columns[field]), 'created_by'].join(', ')
            const placeholders = [...fields, 'created_by'].map(() => '?').join(', ')
            const [insertResult] = await conn.query(
              `INSERT INTO ${table} (${columnList})
               VALUES (${placeholders})`,
              [...fields.map((field) => serializeFieldValue(section, field, values)), userId]
            )
            const [rows] = await conn.query(
              `SELECT ${selectColumns(section)}
               FROM ${table}
               WHERE id = ?
               LIMIT 1`,
              [insertResult.insertId]
            )
            return formatRow(section, rows[0])
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async updateById(section, id, values, auditUserId = null) {
      if (!isValidId(id)) return null
      const { table, columns } = getSection(section)
      const fields = Object.keys(columns)
      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const assignments = fields.map((field) => `${columns[field]} = ?`)
            await conn.query(
              `UPDATE ${table}
               SET ${assignments.join(', ')},
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = ?
               WHERE id = ?`,
              [...fields.map((field) => serializeFieldValue(section, field, values)), userId, Number(id)]
            )
            const [rows] = await conn.query(
              `SELECT ${selectColumns(section)}
               FROM ${table}
               WHERE id = ?
               LIMIT 1`,
              [Number(id)]
            )
            return rows[0] ? formatRow(section, rows[0]) : null
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async deleteById(section, id, auditUserId = null) {
      if (!isValidId(id)) return false
      const { table } = getSection(section)
      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [result] = await conn.query(`DELETE FROM ${table} WHERE id = ?`, [Number(id)])
            return result.affectedRows > 0
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },
  }
}

export const defaultProfileContentRepository = createProfileContentRepository()
