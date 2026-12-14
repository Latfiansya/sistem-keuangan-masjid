// Helper pencarian riwayat kwitansi sisi klien berbasis indeks ternormalisasi (tanpa query server tambahan).

const MONTHS_FULL = [
  'januari', 'februari', 'maret', 'april', 'mei', 'juni',
  'juli', 'agustus', 'september', 'oktober', 'november', 'desember',
]

const MONTHS_SHORT = [
  'jan', 'feb', 'mar', 'apr', 'mei', 'jun',
  'jul', 'agu', 'sep', 'okt', 'nov', 'des',
]

export function normalizeReceiptSearchText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim()
}

function parseReceiptDateParts(rawDate) {
  const value = String(rawDate || '').trim()
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value)
  if (dmy) return { dd: dmy[1], mm: dmy[2], year: dmy[3] }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (iso) return { dd: iso[3], mm: iso[2], year: iso[1] }
  return null
}

function buildReceiptDateTokens(rawDate) {
  const parts = parseReceiptDateParts(rawDate)
  if (!parts) return normalizeReceiptSearchText(rawDate)
  const { dd, mm, year } = parts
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

function buildReceiptAmountTokens(amount) {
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

export function buildReceiptSearchIndex(receipts = []) {
  return receipts.map((receipt) => {
    const typeLabel = receipt.type === 'pengeluaran' ? 'pengeluaran keluar' : 'pemasukan masuk infaq'
    const numberText = receipt.number ? `no. ${receipt.number} no ${receipt.number} ${receipt.number}` : ''
    const { amountDigits, amountText } = buildReceiptAmountTokens(receipt.amount)
    const searchText = normalizeReceiptSearchText([
      numberText,
      receipt.payer,
      receipt.purpose,
      typeLabel,
      receipt.categoryLabel,
      receipt.method,
      receipt.status,
      buildReceiptDateTokens(receipt.date),
      amountText,
    ].filter(Boolean).join(' '))

    return {
      receipt,
      searchText,
      amountDigits,
    }
  })
}

function parseQueryTokens(rawQuery) {
  const normalized = normalizeReceiptSearchText(rawQuery)
  if (!normalized) return { normalized: '', compactDigits: '', tokens: [] }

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

function matchesReceiptEntry(entry, parsed) {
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

export function filterReceipts(indexedReceipts = [], query = '') {
  const parsed = parseQueryTokens(query)
  if (!parsed.normalized) return indexedReceipts.map((entry) => entry.receipt)
  const results = []
  for (const entry of indexedReceipts) {
    if (matchesReceiptEntry(entry, parsed)) results.push(entry.receipt)
  }
  return results
}
