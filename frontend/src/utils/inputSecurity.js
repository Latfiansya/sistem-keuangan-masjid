const HTML_TAG_CHAR_PATTERN = /[<>]/
const DANGEROUS_PROTOCOL_PATTERN = /\b(?:javascript|vbscript)\s*:|\bdata\s*:\s*(?:text\/html|image\/svg\+xml)/i
const EVENT_HANDLER_PATTERN = /\bon[a-z]{2,}\s*=/i
const REPEATED_CHAR_PATTERN = /^(.)\1+$/u

export const ADMIN_PASSWORD_POLICY_HINT =
  'Minimal 8 karakter, kombinasikan huruf besar, huruf kecil, angka, dan simbol.'

export const REPORT_ACCESS_CODE_POLICY_HINT =
  'Minimal 8 karakter, kombinasikan huruf dan angka. Hindari pola umum seperti 12345678.'

const WEAK_ADMIN_PASSWORDS = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'password1!',
  'password@1',
  'password@123',
  'p@ssw0rd',
  'p@ssword1',
  'admin123',
  'admin1234',
  'admin123!',
  'admin@123',
  'admin#123',
  'qwerty12',
  'qwerty123',
  'qwerty1!',
  'welcome1!',
  '12345678',
  '123456789',
  '1234567890',
  'aaaaaaaa',
  'masjid123',
  'masjid123!',
  'alhidayah',
  'alhidayah1!',
  'rahasia123',
  'rahasia123!',
])

const WEAK_REPORT_CODES = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  '00000000',
  '11111111',
  '87654321',
  'password',
  'password1',
  'password12',
  'password123',
  'demo123',
  'demo1234',
  'admin123',
  'admin1234',
  'qwerty12',
  'qwerty123',
  'abcd1234',
  'a1b2c3d4',
  'masjid12',
  'masjid123',
  'laporan1',
  'laporan12',
  'laporan123',
  'rahasia1',
  'rahasia12',
])

function hasControlChars(value) {
  return [...String(value ?? '')].some((character) => {
    const code = character.codePointAt(0)
    return code < 32 || code === 127
  })
}

// Mendeteksi tag HTML, protokol skrip/HTML berbahaya, dan atribut event handler
// sambil tetap mengizinkan tanda baca wajar bahasa Indonesia (mis. Jum'at, &, (), /, -, Rp).
export function hasDangerousInput(value) {
  if (typeof value !== 'string' || !value) return false
  return (
    HTML_TAG_CHAR_PATTERN.test(value) ||
    DANGEROUS_PROTOCOL_PATTERN.test(value) ||
    EVENT_HANDLER_PATTERN.test(value)
  )
}

export function getDangerousInputMessage(label = 'Input') {
  return `${label} tidak boleh mengandung tag HTML atau karakter/skrip berbahaya.`
}

// Sinkron dengan aturan backend untuk pembuatan akun baru / perubahan password akun pengurus.
export function validateAdminPasswordStrength(password, email = '') {
  if (typeof password !== 'string' || !password.trim()) {
    return 'Password wajib diisi.'
  }
  if (password.length < 8 || password.length > 128 || hasControlChars(password)) {
    return 'Password minimal 8 karakter, maksimal 128 karakter, dan tanpa karakter kontrol.'
  }
  if (
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/[0-9]/.test(password) ||
    !/[^A-Za-z0-9\s]/.test(password)
  ) {
    return 'Password wajib mengombinasikan huruf besar, huruf kecil, angka, dan simbol.'
  }
  const normalized = password.trim().toLowerCase()
  if (REPEATED_CHAR_PATTERN.test(normalized) || WEAK_ADMIN_PASSWORDS.has(normalized)) {
    return 'Password terlalu lemah atau mudah ditebak. Gunakan kombinasi yang lebih unik.'
  }
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (normalizedEmail) {
    const localPart = normalizedEmail.split('@')[0] || ''
    if (normalized === normalizedEmail || (localPart.length >= 3 && normalized === localPart)) {
      return 'Password tidak boleh sama dengan alamat email.'
    }
  }
  return ''
}

// Sinkron dengan aturan backend untuk perubahan kode akses laporan publik.
export function validateReportAccessCodeStrength(code) {
  if (typeof code !== 'string' || !code.trim()) {
    return 'Kode akses baru wajib diisi.'
  }
  if (code.length < 8 || code.length > 128 || hasControlChars(code)) {
    return 'Kode akses minimal 8 karakter, maksimal 128 karakter, dan tanpa karakter kontrol.'
  }
  if (!/[a-zA-Z]/.test(code) || !/[0-9]/.test(code)) {
    return 'Kode akses wajib mengombinasikan huruf dan angka.'
  }
  const normalized = code.trim().toLowerCase()
  if (REPEATED_CHAR_PATTERN.test(normalized) || WEAK_REPORT_CODES.has(normalized)) {
    return 'Kode akses terlalu lemah atau mudah ditebak. Gunakan kombinasi huruf dan angka yang lebih unik.'
  }
  return ''
}
