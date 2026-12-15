import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

let server, CustomSelect, CustomDatePicker, CustomTimePicker, OperatingHoursPicker

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    server: { middlewareMode: true, ws: false, hmr: false },
    appType: 'custom',
  })
  ;({ default: CustomSelect } = await server.ssrLoadModule('/src/components/CustomSelect.jsx'))
  ;({ default: CustomDatePicker } = await server.ssrLoadModule('/src/components/CustomDatePicker.jsx'))
  ;({ default: CustomTimePicker } = await server.ssrLoadModule('/src/components/CustomTimePicker.jsx'))
  ;({ default: OperatingHoursPicker } = await server.ssrLoadModule('/src/components/OperatingHoursPicker.jsx'))
})

after(async () => { await server?.close() })

test('CustomSelect merender combobox terstandar dengan input tersembunyi tanpa <select> bawaan', () => {
  const html = renderToStaticMarkup(h(CustomSelect, {
    id: 'role-filter',
    name: 'role',
    ariaLabel: 'Filter peran',
    value: 'admin',
    placeholder: 'Pilih peran',
    options: [
      { value: 'all', label: 'Semua' },
      { value: 'admin', label: 'Admin' },
    ],
    onChange: () => {},
  }))
  assert.match(html, /role="combobox"/)
  assert.match(html, /aria-expanded="false"/)
  assert.match(html, /aria-label="Filter peran"/)
  assert.match(html, /<input type="hidden" name="role" value="admin"\/>/)
  assert.match(html, />Admin</)
  assert.doesNotMatch(html, /<select\b/)
})

test('CustomDatePicker memformat tanggal ISO ke DD/MM/YYYY tanpa input date bawaan', () => {
  const html = renderToStaticMarkup(h(CustomDatePicker, {
    id: 'start-date',
    name: 'startDate',
    ariaLabel: 'Tanggal awal',
    value: '2026-04-05',
    clearable: true,
    onChange: () => {},
  }))
  assert.match(html, /aria-label="Tanggal awal"/)
  assert.match(html, />05\/04\/2026</)
  assert.match(html, /<input type="hidden" name="startDate" value="2026-04-05"\/>/)
  assert.doesNotMatch(html, /type="date"/)
})

test('CustomTimePicker dan OperatingHoursPicker merender UI kustom tanpa input time/select bawaan', () => {
  const timeHtml = renderToStaticMarkup(h(CustomTimePicker, {
    id: 'agenda-time',
    ariaLabel: 'Jam mulai',
    value: '18.30',
    onChange: () => {},
  }))
  assert.match(timeHtml, />18\.30</)
  assert.doesNotMatch(timeHtml, /type="time"|<select\b|lucide-clock|custom-control-leading/)

  const hoursHtml = renderToStaticMarkup(h(OperatingHoursPicker, {
    id: 'office-hours',
    value: 'Setiap hari | 08.00 – 17.00 WIB',
    onChange: () => {},
  }))
  assert.match(hoursHtml, />Setiap hari</)
  assert.match(hoursHtml, />08\.00</)
  assert.match(hoursHtml, /class="custom-hours-sep"[^>]*>–</)
  assert.match(hoursHtml, />17\.00</)
  assert.match(hoursHtml, /Setiap hari \| 08\.00 – 17\.00 WIB/)
  assert.doesNotMatch(hoursHtml, /type="time"|<select\b|custom-hours-unit|lucide-clock|lucide-calendar-days/)
})
