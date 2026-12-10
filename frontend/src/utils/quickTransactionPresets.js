const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

// Mengembalikan tanggal hari ini zona WIB (Asia/Jakarta) dalam format YYYY-MM-DD.
export function getTodayWibIsoDate(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return formatter.format(date)
}

export function normalizeQuickDescription(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ')
}

function subtractDaysIso(isoDate, days) {
  const match = ISO_DATE_PATTERN.exec(String(isoDate || ''))
  if (!match) return ''
  const utcMs = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const shifted = new Date(utcMs - days * 86_400_000)
  return shifted.toISOString().slice(0, 10)
}

function aggregateDescriptionPresets(items) {
  const groups = new Map()

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    const cleanLabel = normalizeQuickDescription(item?.description)
    if (!cleanLabel) continue
    const key = cleanLabel.toLowerCase()
    const date = typeof item?.date === 'string' && ISO_DATE_PATTERN.test(item.date) ? item.date : ''
    const existing = groups.get(key)

    if (!existing) {
      groups.set(key, {
        label: cleanLabel,
        count: 1,
        latestDate: date,
        latestIndex: index,
      })
      continue
    }

    existing.count += 1
    // Simpan ejaan dari kemunculan tanggal terbaru (jika tanggal sama, utamakan kemunculan yang lebih awal pada daftar terbaru).
    if (date > existing.latestDate) {
      existing.latestDate = date
      existing.label = cleanLabel
      existing.latestIndex = index
    }
  }

  return [...groups.values()].sort((a, b) => (
    (b.count - a.count)
    || b.latestDate.localeCompare(a.latestDate)
    || a.latestIndex - b.latestIndex
    || a.label.localeCompare(b.label, 'id')
  ))
}

// Menyusun chip "Uraian Cepat" berdasarkan frekuensi tertinggi lalu keterbaruan
// pada jendela 90 hari terakhir (fallback seluruh riwayat bila hasil unik < 5).
export function getQuickDescriptionPresets(
  transactions,
  {
    type,
    categoryId,
    referenceDate = getTodayWibIsoDate(),
    windowDays = 90,
    minUniqueForWindow = 5,
    limit = 6,
  } = {}
) {
  if (!Array.isArray(transactions) || !type || !categoryId || limit <= 0) {
    return []
  }

  const matching = transactions.filter(
    (item) => item && item.type === type && item.categoryId === categoryId && normalizeQuickDescription(item.description)
  )
  if (!matching.length) return []

  const refIso = ISO_DATE_PATTERN.test(String(referenceDate || '')) ? String(referenceDate) : getTodayWibIsoDate()
  const cutoffIso = subtractDaysIso(refIso, windowDays)
  const recentMatching = cutoffIso
    ? matching.filter((item) => typeof item.date === 'string' && item.date >= cutoffIso)
    : matching

  const recentGroups = aggregateDescriptionPresets(recentMatching)
  const chosen = recentGroups.length >= minUniqueForWindow
    ? recentGroups
    : aggregateDescriptionPresets(matching)

  return chosen.slice(0, limit).map(({ label, count, latestDate }) => ({
    label,
    count,
    latestDate,
  }))
}

// Menyusun nilai awal formulir Tambah Transaksi untuk aksi Duplikat (Catat Lagi)
// dengan tanggal otomatis diisi hari ini (WIB).
export function buildDuplicateTransactionValues(transaction, now = new Date()) {
  if (!transaction) return null
  return {
    date: getTodayWibIsoDate(now),
    categoryId: transaction.categoryId || '',
    description: transaction.description || '',
    amount: transaction.amount !== undefined && transaction.amount !== null ? String(transaction.amount) : '',
    personName: '',
    showDonorNamePublic: false,
    notes: transaction.notes || '',
    createReceipt: false,
    receiptPaymentMethod: 'Tunai',
  }
}
