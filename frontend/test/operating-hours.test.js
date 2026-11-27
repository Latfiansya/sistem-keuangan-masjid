import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  OPERATING_DAYS,
  formatOperatingDays,
  formatOperatingHours,
  parseOperatingHours,
  validateOperatingHours,
} from '../src/utils/operatingHours.js'

test('formatOperatingDays meringkas 7 hari, rentang berurutan, acak terurut, dan 1 hari', () => {
  assert.equal(formatOperatingDays([...OPERATING_DAYS]), 'Setiap hari')
  assert.equal(formatOperatingDays(['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']), 'Setiap hari')
  assert.equal(formatOperatingDays(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']), 'Senin – Sabtu')
  assert.equal(formatOperatingDays(['Rabu', 'Jumat', 'Senin']), 'Senin, Rabu, Jumat')
  assert.equal(formatOperatingDays(['Jumat']), 'Jumat')
  assert.equal(formatOperatingDays([]), '')
})

test('formatOperatingHours menghasilkan teks terstandar dengan WIB', () => {
  assert.equal(
    formatOperatingHours({ days: [...OPERATING_DAYS], openTime: '08.00', closeTime: '17.00' }),
    'Setiap hari | 08.00 – 17.00 WIB'
  )
  assert.equal(
    formatOperatingHours({ days: ['Senin', 'Selasa', 'Rabu'], openTime: '09:00', closeTime: '16:30' }),
    'Senin – Rabu | 09.00 – 16.30 WIB'
  )
})

test('parseOperatingHours memulihkan hari dan jam dari berbagai format DB historis', () => {
  assert.deepEqual(parseOperatingHours('Setiap hari, 08.00 – 17.00 WIB'), {
    days: [...OPERATING_DAYS],
    openTime: '08.00',
    closeTime: '17.00',
  })
  assert.deepEqual(parseOperatingHours('Senin - Jumat | 08:00 - 16:00 WIB'), {
    days: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'],
    openTime: '08.00',
    closeTime: '16.00',
  })
  assert.deepEqual(parseOperatingHours('Senin, Rabu, Jumat, 07.30 – 11.30 WIB'), {
    days: ['Senin', 'Rabu', 'Jumat'],
    openTime: '07.30',
    closeTime: '11.30',
  })
  assert.deepEqual(parseOperatingHours(''), {
    days: [],
    openTime: '',
    closeTime: '',
  })
})

test('validateOperatingHours menolak pilihan parsial dan jam tutup <= jam buka', () => {
  assert.equal(validateOperatingHours({ days: [], openTime: '', closeTime: '' }), '')
  assert.ok(validateOperatingHours({ days: ['Senin'], openTime: '', closeTime: '17.00' }))
  assert.ok(validateOperatingHours({ days: [], openTime: '08.00', closeTime: '17.00' }))
  assert.match(
    validateOperatingHours({ days: ['Senin'], openTime: '17.00', closeTime: '08.00' }),
    /lebih akhir/
  )
  assert.match(
    validateOperatingHours({ days: ['Senin'], openTime: '08.00', closeTime: '08.00' }),
    /lebih akhir/
  )
  assert.equal(validateOperatingHours({ days: ['Senin'], openTime: '08.00', closeTime: '17.00' }), '')
})
