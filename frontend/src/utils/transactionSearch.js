// Helper pencarian & pengurutan transaksi sisi klien berbasis indeks ternormalisasi (tanpa query server tambahan).

const MONTHS_FULL = [
  'januari', 'februari', 'maret', 'april', 'mei', 'juni',
  'juli', 'agustus', 'september', 'oktober', 'november', 'desember',
]

const MONTHS_SHORT = [
  'jan', 'feb', 'mar', 'apr', 'mei', 'jun',
  'jul', 'agu', 'sep', 'okt', 'nov', 'des',
]

export function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim()
}

function buildDateTokens(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''))
  if (!match) return normalizeSearchText(isoDate)
  const [, year, mm, dd] = match
  const monthIndex = Number(mm) - 1
  const dayNum = String(Number(dd))
  const monthNum = String(Number(mm))
  const monthFull = MONTHS_FULL[monthIndex] || ''
  const monthShort = MONTHS_SHORT[monthIndex] || ''
  const extraAlias = monthIndex === 7 ? 'agt' : ''
  const shortYear = year.slice(-2)

  return [
    `${year}-${mm}-${dd}`,
    `${dd}/${mm}/${year}`,
    `${dd}-${mm}-${year}`,
    `${dd}/${mm}/${shortYear}`,
    `${dd}-${mm}-${shortYear}`,
    `${dayNum}/${monthNum}/${year}`,
    `${dayNum}-${monthNum}-${year}`,
    `${dd}/${mm}`,
    `${dd}-${mm}`,
    `${dayNum} ${monthFull} ${year}`,
    `${dd} ${monthFull} ${year}`,
    `${dayNum} ${monthShort} ${year}`,
    `${dd} ${monthShort} ${year}`,
    `${monthFull} ${year}`,
    `${monthShort} ${year}`,
    monthFull,
    monthShort,
    extraAlias,
    year,
  ].filter(Boolean).join(' ')
}

function buildAmountTokens(amount) {
  const numeric = Math.trunc(Number(amount))
  if (!Number.isFinite(numeric)) return { amountDigits: '', amountText: '' }
  const plain = String(Math.abs(numeric))
  const dotted = plain.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const comma = plain.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return {
    amountDigits: plain,
    amountText: `${plain} ${dotted} ${comma} rp${plain} rp ${plain} rp ${dotted} rp${dotted}`,
  }
}

export function compareTransactionsByDate(a, b, sortOrder = 'desc') {
  const dateDiff = String(a?.date || '').localeCompare(String(b?.date || ''))
  if (dateDiff !== 0) return sortOrder === 'asc' ? dateDiff : -dateDiff

  const aId = String(a?.id ?? '')
  const bId = String(b?.id ?? '')
  const bothNumeric = /^\d+$/.test(aId) && /^\d+$/.test(bId)
  const idDiff = bothNumeric ? Number(aId) - Number(bId) : aId.localeCompare(bId)
  return sortOrder === 'asc' ? idDiff : -idDiff
}

// Memprakomputasi indeks teks & nominal per transaksi (di-memoize di komponen agar pencarian tetap ringan).
export function buildTransactionSearchIndex(transactions = [], categories = []) {
  const categoryMap = new Map(categories.map((item) => [item.id, item.label || '']))
  return transactions.map((transaction) => {
    const categoryLabel = categoryMap.get(transaction.categoryId) || ''
    const { amountDigits, amountText } = buildAmountTokens(transaction.amount)
    const searchText = normalizeSearchText([
      transaction.description,
      transaction.notes,
      transaction.personName,
      categoryLabel,
      buildDateTokens(transaction.date),
      amountText,
    ].filter(Boolean).join(' '))

    return {
      transaction,
      categoryId: transaction.categoryId,
      searchText,
      amountDigits,
    }
  })
}

function parseQueryTokens(rawQuery) {
  const normalized = normalizeSearchText(rawQuery)
  if (!normalized) return { normalized: '', compactDigits: '', tokens: [] }

  // Deteksi query nominal utuh seperti "Rp 117.000", "117.000", atau "117000".
  const strippedCurrency = normalized.replace(/^rp\.?\s*/u, '')
  const compactDigits = /^[\d.,\s]+$/u.test(strippedCurrency)
    ? strippedCurrency.replace(/[^\d]/gu, '')
    : ''

  const rawTokens = normalized.split(' ').filter(Boolean)
  const tokens = []
  for (let i = 0; i < rawTokens.length; i += 1) {
    const token = rawTokens[i]
    if ((token === 'rp' || token === 'rp.') && rawTokens[i + 1] && /^[\d.,]+$/u.test(rawTokens[i + 1])) {
      tokens.push(`rp ${rawTokens[i + 1]}`)
      i += 1
    } else {
      tokens.push(token)
    }
  }

  return { normalized, compactDigits, tokens }
}

function matchesSearchEntry(entry, parsed) {
  if (!parsed.normalized) return true
  if (parsed.compactDigits) {
    if (entry.amountDigits.includes(parsed.compactDigits) || entry.searchText.includes(parsed.normalized)) {
      return true
    }
  }
  return parsed.tokens.every((token) => {
    if (entry.searchText.includes(token)) return true
    const stripped = token.replace(/^rp\.?\s*/u, '')
    if (/^[\d.,]+$/u.test(stripped)) {
      const digits = stripped.replace(/[^\d]/gu, '')
      if (digits && (entry.amountDigits.includes(digits) || entry.searchText.includes(digits))) {
        return true
      }
    }
    return false
  })
}

// Komposisi filter berurutan: rentang tanggal & jenis -> filter kategori dulu -> search index pada subset -> sortir tanggal.
export function filterAndSearchTransactions(
  indexedRows = [],
  { range = null, type = '', categoryId = '', query = '', sortOrder = 'desc' } = {}
) {
  const parsed = parseQueryTokens(query)
  const results = []

  for (const entry of indexedRows) {
    const trx = entry.transaction
    if (range && (trx.date < range.startDate || trx.date > range.endDate)) continue
    if (type && trx.type !== type) continue
    if (categoryId && entry.categoryId !== categoryId) continue
    if (parsed.normalized && !matchesSearchEntry(entry, parsed)) continue
    results.push(trx)
  }

  results.sort((a, b) => compareTransactionsByDate(a, b, sortOrder))
  return results
}
