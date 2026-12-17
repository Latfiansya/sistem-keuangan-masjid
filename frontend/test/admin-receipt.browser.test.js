import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const baseUrl = process.env.ADMIN_BROWSER_QA_URL
const cdpUrl = process.env.REPORT_BROWSER_CDP_URL
const phase = process.env.ADMIN_DASHBOARD_QA_PHASE === 'production' ? 'production' : 'development'

test('Kwitansi lokal, modal, PNG nyata dan toast pada Chrome QA', {
  skip: !baseUrl || !cdpUrl ? 'Jalankan frontend dan Chrome QA sesuai README.' : false,
  timeout: 60000,
}, async (t) => {
  const output = fileURLToPath(new URL(`../../tmp/admin111-qa/${phase}/`, import.meta.url))
  await mkdir(`${output}downloads`, { recursive: true })
  const target = await (await fetch(`${cdpUrl}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }) })
  let sequence = 0
  const pending = new Map()
  const failures = []
  const requests = []
  const downloads = []
  ws.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data)
    if (message.id) {
      const request = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) request.reject(message.error)
      else request.resolve(message.result)
    }
    if (message.method === 'Runtime.exceptionThrown') failures.push(message.params.exceptionDetails.text)
    if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) failures.push(message.params.response.url)
    if (message.method === 'Network.requestWillBeSent' && ['Fetch', 'XHR'].includes(message.params.type) && message.params.request.url.startsWith('http') && !message.params.request.url.includes('/assets/')) requests.push(message.params.request.url)
    if (message.method === 'Browser.downloadWillBegin') downloads.push(message.params)
    if (message.method === 'Browser.downloadProgress') {
      const file = downloads.find((item) => item.guid === message.params.guid)
      if (file) Object.assign(file, message.params)
    }
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.text)
    return result.result.value
  }
  const waitFor = async (expression) => {
    for (let attempt = 0; attempt < 300; attempt++) { if (await evaluate(expression)) return; await new Promise((resolve) => setTimeout(resolve, 20)) }
    assert.fail(`Kondisi browser tidak tercapai: ${expression}`)
  }
  const click = async (selector) => {
    const point = await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 })
  }
  const key = async (value, code, extra = {}) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: value, code: value, windowsVirtualKeyCode: code, ...(type === 'keyDown' && value === 'Enter' ? { text: '\r' } : {}), ...extra }) }
  const fill = async (name, value) => {
    await evaluate(`document.querySelector('#admin-receipt-${name}').focus();document.querySelector('#admin-receipt-${name}').select()`)
    if (value === '') await key('Backspace', 8)
    else await send('Input.insertText', { text: value })
  }
  const pickSelect = async (id, label) => {
    await evaluate(`document.querySelector('#${id}').click()`)
    await waitFor('!!document.querySelector(".custom-select-menu")')
    await evaluate(`[...document.querySelectorAll('.custom-select-option')].find(e=>e.textContent.trim()===${JSON.stringify(label)}).click()`)
    await waitFor('!document.querySelector(".custom-select-menu")')
  }
  const method = (value) => pickSelect('admin-receipt-method', value)
  const setDate = async (iso) => {
    const [year, month, day] = iso.split('-')
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
    await evaluate('document.querySelector("#admin-receipt-date").click()')
    await waitFor('!!document.querySelector(".custom-date-popover")')
    await evaluate('document.querySelector(".custom-date-caption button:last-child").click()')
    await waitFor('!!document.querySelector(".custom-date-quick-grid--years")')
    await evaluate(`[...document.querySelectorAll(".custom-date-quick-item")].find(e=>e.textContent.trim()===${JSON.stringify(year)}).click()`)
    await evaluate('document.querySelector(".custom-date-caption button:first-child").click()')
    await waitFor('!!document.querySelector(".custom-date-quick-grid")')
    await evaluate(`[...document.querySelectorAll(".custom-date-quick-item")].find(e=>e.textContent.trim()===${JSON.stringify(monthNames[Number(month) - 1])}).click()`)
    await waitFor(`!!document.querySelector('.custom-date-day[aria-label="${day}/${month}/${year}"]')`)
    await evaluate(`document.querySelector('.custom-date-day[aria-label="${day}/${month}/${year}"]').click()`)
    await waitFor('!document.querySelector(".custom-date-popover")')
  }
  const navigateSidebar = async (href) => {
    if (await evaluate('innerWidth<1024')) {
      await click('.admin-menu-toggle')
      await waitFor('!!document.querySelector(".admin-sidebar--open")')
      await waitFor('Math.abs(document.querySelector(".admin-sidebar").getBoundingClientRect().left)<1')
    }
    await click(`.admin-nav-link[href="${href}"]`)
  }
  const save = () => click('.admin-receipt-confirm')
  const open = async () => {
    await evaluate('window.__qaReceiptNav=true')
    const nav = await send('Page.navigate', { url: `${baseUrl}/admin/kwitansi` })
    if (!nav.loaderId) await evaluate('delete window.__qaReceiptNav')
    await waitFor('!window.__qaReceiptNav && document.readyState === "complete" && !!document.querySelector(".admin-receipt-create")')
    await evaluate('document.fonts.ready')
  }
  const screenshot = async (name, full = false) => {
    const size = await evaluate('({width:innerWidth,height:document.documentElement.scrollHeight})')
    const png = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full, ...(full ? { clip: { x: 0, y: 0, ...size, scale: 1 } } : {}) })
    await writeFile(`${output}${name}.png`, Buffer.from(png.data, 'base64'))
  }
  const readDownload = async (index) => {
    for (let attempt = 0; attempt < 300; attempt++) {
      const file = downloads[index]
      if (file?.state === 'completed') return { ...file, bytes: await readFile(`${output}downloads/${file.guid}`) }
      assert.notEqual(file?.state, 'canceled')
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.fail('Unduhan PNG tidak selesai.')
  }
  const noOverflow = async () => {
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    assert.equal(await evaluate('[...document.querySelectorAll(".admin-receipt-dialog[open],.admin-receipt-preview-dialog[open]")].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&e.scrollWidth<=e.clientWidth})'), true)
  }
  try {
    await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable')
    await send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: `${output}downloads`, eventsEnabled: true })
    await t.test('empat viewport: navigasi, modal native/keyboard, lima field, validasi, batal dan preview lokal', async () => {
      for (const [width, height] of [[1728, 1080], [1366, 768], [768, 1024], [390, 844]]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
        await send('Page.navigate', { url: `${baseUrl}/admin/kategori-dana` })
        await waitFor('!!document.querySelector(".admin-categories-add")')
        const referenceButton = await evaluate('(()=>{const s=getComputedStyle(document.querySelector(".admin-categories-add"));return [s.height,s.fontSize,s.padding,s.borderRadius,s.lineHeight]})()')
        await open()
        assert.deepEqual(await evaluate('(()=>{const s=getComputedStyle(document.querySelector(".admin-receipt-create"));return [s.height,s.fontSize,s.padding,s.borderRadius,s.lineHeight]})()'), referenceButton)
        assert.equal(await evaluate('document.querySelector(".admin-topbar h1").textContent'), 'Kwitansi')
        assert.equal(await evaluate('document.querySelector(".admin-nav-link[aria-current=page]").getAttribute("href")'), '/admin/kwitansi')
        assert.match(await evaluate('document.querySelector(".admin-receipt-history").textContent'), /Belum ada kwitansi/)
        await screenshot(`kwitansi-${width}-awal`, true)
        await click('.admin-receipt-create')
        await waitFor('!!document.querySelector(".admin-receipt-dialog[open]")')
        assert.equal(await evaluate('document.querySelector(".admin-receipt-dialog").matches(":modal")'), true)
        assert.equal(await evaluate('document.querySelectorAll(".admin-receipt-dialog input[type=date],.admin-receipt-dialog select").length'), 0)
        assert.equal(await evaluate('(()=>{const d=new Date(),p=n=>String(n).padStart(2,"0");return document.querySelector(".admin-receipt-dialog input[type=hidden][name=date]").value===`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`})()'), true)
        await screenshot(`kwitansi-${width}-modal`)
        await save()
        assert.equal(await evaluate('document.querySelectorAll(".admin-receipt-error").length'), 4)
        for (let i = 0; i < 10; i++) { await key('Tab', 9); assert.equal(await evaluate('!!document.activeElement.closest("dialog")'), true) }
        await fill('payer', ' Hamba Allah ')
        await fill('amount', '0')
        await fill('purpose', 'Donasi pembangunan masjid')
        await method('Transfer Bank')
        await save()
        assert.equal(await evaluate('document.querySelectorAll(".admin-receipt-error").length'), 1)
        await fill('amount', '1250000')
        assert.equal(await evaluate('document.querySelector("#admin-receipt-amount").value'), '1.250.000')
        assert.equal(await evaluate('document.querySelector(".admin-receipt-confirm svg")'), null)
        await screenshot(`kwitansi-${width}-rupiah`)
        await setDate('2026-11-10')
        if (width === 390) { await evaluate('document.querySelector("#admin-receipt-payer").focus()'); await key('Enter', 13) }
        else await save()
        await waitFor('!document.querySelector(".admin-receipt-dialog") && !!document.querySelector(".admin-receipt-preview-dialog[open]")')
        const text = await evaluate('document.querySelector(".admin-receipt-preview-dialog").textContent')
        assert.match(text, /Hamba Allah/)
        assert.match(text, /1\.250\.000/)
        assert.match(text, /Donasi pembangunan masjid/)
        assert.match(text, /Transfer Bank/)
        assert.match(text, /10\/11\/2026|10 November 2026/)
        await noOverflow()
        await screenshot(`kwitansi-${width}-isi`, true)
        await click('.admin-receipt-preview-cancel')
        await waitFor('!document.querySelector(".admin-receipt-preview-dialog")')
        assert.equal(await evaluate('document.querySelectorAll(".admin-receipt-history-list li").length'), 1)
        for (const close of ['escape', 'cancel', 'x']) {
          await click('.admin-receipt-create')
          await waitFor('!!document.querySelector(".admin-receipt-dialog[open]")')
          await setDate('2024-02-29')
          await fill('payer', 'Perubahan dibatalkan')
          if (close === 'escape') await key('Escape', 27)
          else await click(close === 'cancel' ? '.admin-receipt-dialog footer button[type=button]' : '.admin-receipt-dialog header button')
          await waitFor('!document.querySelector(".admin-receipt-dialog")')
          assert.equal(await evaluate('document.querySelectorAll(".admin-receipt-history-list li").length'), 1)
          assert.equal(await evaluate('document.body.style.overflow'), '')
        }
      }
    })
    await t.test('PNG lanskap (<100 KB) dapat dibuka, sukses setelah trigger dan toast hilang otomatis', async () => {
      await open()
      await click('.admin-receipt-create')
      await waitFor('!!document.querySelector(".admin-receipt-dialog[open]")')
      await fill('payer', 'Hamba Allah')
      await fill('amount', '1250000')
      await fill('purpose', 'Infaq pembangunan masjid')
      await method('Transfer Bank')
      await setDate('2026-11-10')
      await save()
      await waitFor('!!document.querySelector(".admin-receipt-preview-dialog[open]")')
      for (const [width, height] of [[1728, 1080], [390, 844]]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
        await evaluate(`window.originalToBlob=HTMLCanvasElement.prototype.toBlob;window.originalAnchorClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){window.receiptDownloadUrl=this.href;return originalAnchorClick.call(this)}`)
        const index = downloads.length
        await click('.admin-receipt-preview-download')
        await waitFor('!!document.querySelector(".admin-receipt-preview-toast--success")')
        await evaluate('HTMLAnchorElement.prototype.click=originalAnchorClick')
        const toastStart = Date.now()
        assert.match(await evaluate('document.querySelector(".admin-receipt-preview-toast").textContent'), /Kwitansi berhasil diunduh/)
        assert.equal(await evaluate('document.querySelector(".admin-receipt-preview-toast").getAttribute("role")'), 'status')
        const file = await readDownload(index)
        assert.equal(file.suggestedFilename, 'draft-kwitansi-masjid-al-hidayah-2026-11-10.png')
        assert.equal(file.bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
        const pngWidth = file.bytes.readUInt32BE(16)
        const pngHeight = file.bytes.readUInt32BE(20)
        assert.ok(pngWidth >= 1000 && pngWidth <= 1200, `width=${pngWidth}`)
        assert.ok(pngHeight >= 340 && pngHeight <= 420, `height=${pngHeight}`)
        assert.ok(file.bytes.length < 100_000, `size=${file.bytes.length}`)
        await writeFile(`${output}draft-${width}.png`, file.bytes)
        await noOverflow()
        await screenshot(`kwitansi-${width}-toast`)
        await waitFor('!document.querySelector(".admin-receipt-preview-toast")')
        const duration = Date.now() - toastStart
        assert.ok(duration >= 2800 && duration < 5000, `Toast: ${duration}ms`)
      }
    })
    await t.test('gagal render dan gagal memicu unduhan menghasilkan error, tanpa sukses atau berkas tambahan', async () => {
      if (!(await evaluate('!!document.querySelector(".admin-receipt-preview-dialog[open]")'))) {
        await click('.admin-receipt-history-show')
        await waitFor('!!document.querySelector(".admin-receipt-preview-dialog[open]")')
      }
      for (const mode of ['render', 'download']) {
        const index = downloads.length
        await evaluate('window.originalToBlob=HTMLCanvasElement.prototype.toBlob;window.originalAnchorClick=HTMLAnchorElement.prototype.click')
        if (mode === 'render') await evaluate('HTMLCanvasElement.prototype.toBlob=function(callback){callback(null)}')
        else await evaluate('HTMLAnchorElement.prototype.click=function(){throw new Error("Unduhan diblokir untuk QA")}')
        try {
          await click('.admin-receipt-preview-download')
          await waitFor('!!document.querySelector(".admin-receipt-preview-toast--error")')
          assert.match(await evaluate('document.querySelector(".admin-receipt-preview-toast").textContent'), /Kwitansi gagal diproses/)
          assert.equal(await evaluate('!!document.querySelector(".admin-receipt-preview-toast--success")'), false)
          assert.equal(await evaluate('document.querySelector(".admin-receipt-preview-download").disabled'), false)
          assert.equal(downloads.length, index)
          await screenshot(`kwitansi-error-${mode}`)
        } finally {
          await evaluate('HTMLCanvasElement.prototype.toBlob=originalToBlob;HTMLAnchorElement.prototype.click=originalAnchorClick')
        }
        await waitFor('!document.querySelector(".admin-receipt-preview-toast")')
      }
    })
    await t.test('teks panjang tercakup PNG, refresh/navigasi mereset draft tanpa transaksi atau log baru', async () => {
      if (await evaluate('!!document.querySelector(".admin-receipt-preview-dialog[open]")')) {
        await click('.admin-receipt-preview-cancel')
        await waitFor('!document.querySelector(".admin-receipt-preview-dialog")')
      }
      await click('.admin-receipt-create')
      await waitFor('!!document.querySelector(".admin-receipt-dialog[open]")')
      await fill('payer', 'Nama Panjang '.repeat(6).trim())
      await fill('purpose', 'Pembayaran kegiatan dan pemeliharaan masjid. '.repeat(6).trim())
      await fill('amount', '999999999999')
      await method('QRIS')
      await save()
      await waitFor('!!document.querySelector(".admin-receipt-preview-dialog[open]")')
      await noOverflow()
      const index = downloads.length
      await click('.admin-receipt-preview-download')
      await waitFor('!!document.querySelector(".admin-receipt-preview-toast--success")')
      const file = await readDownload(index)
      await writeFile(`${output}draft-teks-panjang.png`, file.bytes)
      assert.ok(file.bytes.length < 100_000, `size=${file.bytes.length}`)
      assert.deepEqual(await evaluate('({local:localStorage.length,session:sessionStorage.length,cookie:document.cookie})'), { local: 0, session: 0, cookie: '' })
      await click('.admin-receipt-preview-cancel')
      await waitFor('!document.querySelector(".admin-receipt-preview-dialog")')
      await navigateSidebar('/admin/activity-log')
      await waitFor('document.querySelectorAll(".admin-activity-card").length===9')
      await navigateSidebar('/admin/kwitansi')
      await waitFor('!!document.querySelector(".admin-receipt-create")')
      assert.match(await evaluate('document.querySelector(".admin-receipt-history").textContent'), /Belum ada kwitansi/)
      await send('Page.navigate', { url: `${baseUrl}/admin/kwitansi/` })
      await waitFor('document.readyState==="complete" && !!document.querySelector(".admin-receipt-create")')
      assert.match(await evaluate('document.querySelector(".admin-receipt-history").textContent'), /Belum ada kwitansi/)
      assert.deepEqual(requests, [])
      assert.deepEqual(failures, [])
    })
    await t.test('default tanggal lokal berbeda dari UTC dan tanggal kabisat tersimpan di draf lokal', async () => {
      await send('Emulation.setTimezoneOverride', { timezoneId: 'America/Los_Angeles' })
      const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `const ReceiptNativeDate=Date;window.Date=class extends ReceiptNativeDate {constructor(...args){super(...(args.length?args:[Date.parse('2026-11-10T01:00:00Z')]))}static now(){return ReceiptNativeDate.parse('2026-11-10T01:00:00Z')}}` })
      try {
        await open()
        await click('.admin-receipt-create')
        await waitFor('!!document.querySelector(".admin-receipt-dialog[open]")')
        assert.equal(await evaluate('document.querySelector(".admin-receipt-dialog input[type=hidden][name=date]").value'), '2026-11-09')
        await fill('payer', 'Contoh tanggal lampau')
        await fill('amount', '1000')
        await fill('purpose', 'Review tanggal kabisat')
        await method('Tunai')
        await setDate('2024-02-29')
        await save()
        await waitFor('!!document.querySelector(".admin-receipt-preview-dialog[open]")')
        assert.match(await evaluate('document.querySelector(".admin-receipt-preview-dialog").textContent'), /29\/02\/2024|29 Februari 2024/)
        await key('Escape', 27)
        await waitFor('!document.querySelector(".admin-receipt-preview-dialog")')
        await open()
        await click('.admin-receipt-create')
        await waitFor('!!document.querySelector(".admin-receipt-dialog[open]")')
        assert.equal(await evaluate('document.querySelector(".admin-receipt-dialog input[type=hidden][name=date]").value'), '2026-11-09')
        await key('Escape', 27)
      } finally {
        await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
        await send('Emulation.setTimezoneOverride', { timezoneId: '' })
      }
    })
  } finally {
    await send('Browser.setDownloadBehavior', { behavior: 'default' })
    ws.close()
    await fetch(`${cdpUrl}/json/close/${target.id}`)
  }
})
