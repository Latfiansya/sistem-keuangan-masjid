import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_RECEIPT_LOGO_SRC,
  compositeExportImagesOntoCanvas,
  computeContainRect,
  createReceiptPng,
  shareReceiptPngFile,
} from '../src/services/adminReceiptExportService.js'

function createFakeCanvas(width, height) {
  const data = new Uint8ClampedArray(width * height * 4)
  const draws = []
  let ops = []
  const ctx = {
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    imageSmoothingEnabled: false,
    imageSmoothingQuality: 'low',
    save() {},
    restore() {},
    clearRect() { data.fill(0) },
    beginPath() { ops = [] },
    moveTo(x, y) { ops.push(['moveTo', x, y]) },
    lineTo(x, y) { ops.push(['lineTo', x, y]) },
    arcTo(x1, y1, x2, y2, r) { ops.push(['arcTo', x1, y1, x2, y2, r]) },
    closePath() {},
    fill() {
      const radiusOp = ops.find((item) => item[0] === 'arcTo')
      const r = radiusOp ? radiusOp[5] : 0
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const idx = (y * width + x) * 4
          const inCorner = (
            (x < r && y < r && ((r - x) ** 2 + (r - y) ** 2 > r ** 2))
            || (x >= width - r && y < r && ((x - (width - r)) ** 2 + (r - y) ** 2 > r ** 2))
            || (x < r && y >= height - r && ((r - x) ** 2 + (y - (height - r)) ** 2 > r ** 2))
            || (x >= width - r && y >= height - r && ((x - (width - r)) ** 2 + (y - (height - r)) ** 2 > r ** 2))
          )
          data[idx + 3] = inCorner ? 0 : 255
        }
      }
    },
    drawImage(src, dx = 0, dy = 0, dw = src.width, dh = src.height) {
      draws.push({ src, dx, dy, dw, dh })
      if (!src._data) return
      if (dx === 0 && dy === 0 && dw === width && dh === height) {
        for (let i = 0; i < data.length; i += 4) {
          if (this.globalCompositeOperation === 'source-in' && data[i + 3] === 0) {
            data[i] = 0
            data[i + 1] = 0
            data[i + 2] = 0
            continue
          }
          data[i] = src._data[i]
          data[i + 1] = src._data[i + 1]
          data[i + 2] = src._data[i + 2]
          data[i + 3] = this.globalCompositeOperation === 'source-in'
            ? Math.min(data[i + 3], src._data[i + 3])
            : src._data[i + 3]
        }
        return
      }
      // Lukis kotak tujuan pada koordinat (dx, dy, dw, dh) memakai warna piksel tengah sumber.
      const x0 = Math.max(0, Math.floor(dx))
      const y0 = Math.max(0, Math.floor(dy))
      const x1 = Math.min(width, Math.ceil(dx + dw))
      const y1 = Math.min(height, Math.ceil(dy + dh))
      const r = src._pixel?.[0] ?? 255
      const g = src._pixel?.[1] ?? 215
      const b = src._pixel?.[2] ?? 0
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const idx = (y * width + x) * 4
          data[idx] = r
          data[idx + 1] = g
          data[idx + 2] = b
          data[idx + 3] = 255
        }
      }
    },
    getImageData() { return { data: new Uint8ClampedArray(data), width, height } },
    putImageData(imageData) { data.set(imageData.data) },
  }
  return {
    width,
    height,
    _data: data,
    _draws: draws,
    getContext() { return ctx },
    toDataURL() { return 'data:image/png;base64,iVBORw0KGgo=' },
  }
}

function createMockSheet({ logoSrc, sheetWidth = 1200, sheetHeight = 410, logoRect = { left: 36, top: 28, width: 54, height: 77 } }) {
  let currentSrc = logoSrc
  const img = {
    get src() { return currentSrc },
    get currentSrc() { return currentSrc },
    style: { visibility: '' },
    complete: true,
    naturalWidth: 640,
    naturalHeight: 191,
    getAttribute(name) { return name === 'src' ? currentSrc : null },
    setAttribute(name, value) { if (name === 'src') currentSrc = value },
    removeAttribute(name) { if (name === 'src') currentSrc = null },
    async decode() {},
    getBoundingClientRect() { return { ...logoRect } },
  }
  const sheet = {
    matches(selector) { return selector === '.admin-receipt-document' },
    querySelectorAll(selector) { return selector === 'img' ? [img] : [] },
    getBoundingClientRect() { return { left: 0, top: 0, width: sheetWidth, height: sheetHeight } },
  }
  return { sheet, img }
}

test('computeContainRect menghitung rasio object-fit: contain akurat untuk lanskap, potret, dan bujur sangkar', () => {
  const landscape = computeContainRect(640, 191, 144, 38)
  assert.equal(Math.round(landscape.height), 38)
  assert.ok(Math.abs(landscape.width - (640 * (38 / 191))) < 0.01)
  assert.ok(landscape.x > 0)
  assert.equal(landscape.y, 0)

  const portrait = computeContainRect(100, 200, 100, 50)
  assert.equal(portrait.width, 25)
  assert.equal(portrait.height, 50)
  assert.equal(portrait.x, 37.5)
  assert.equal(portrait.y, 0)

  assert.deepEqual(computeContainRect(0, 100, 100, 50), { x: 0, y: 0, width: 0, height: 0 })
})

test('createReceiptPng melukis emblem hijau ke Canvas 2D (1200x410), menjaga 4 sudut persegi tajam alpha=255 dan <100 KB, lalu memulihkan DOM', async () => {
  assert.match(DEFAULT_RECEIPT_LOGO_SRC, /assets\/masjid-emblem-green\.png$/)
  const apiLogo = '/assets/masjid-emblem-green.png'
  const { sheet, img } = createMockSheet({ logoSrc: apiLogo })
  const seenUrls = []
  let visibilityDuringToCanvas = null
  let finalBlobCanvas = null

  const result = await createReceiptPng({
    sheet,
    date: '15/11/2026',
    number: '42',
    deps: {
      skipFonts: true,
      getFontEmbedCSS: async () => '@font-face { src: url(data:font/woff2;base64,AA==); }',
      loadImage: async (url) => {
        seenUrls.push(url)
        return { naturalWidth: 180, naturalHeight: 258, _data: new Uint8ClampedArray(16), _pixel: [0, 107, 0] }
      },
      createCanvas: createFakeCanvas,
      toCanvas: async (_node, { width, height, pixelRatio }) => {
        visibilityDuringToCanvas = img.style.visibility
        const c = createFakeCanvas(Math.round(width * pixelRatio), Math.round(height * pixelRatio))
        // Isi latar putih kartu merata (alpha 255)
        for (let i = 0; i < c._data.length; i += 4) {
          c._data[i] = 255
          c._data[i + 1] = 255
          c._data[i + 2] = 255
          c._data[i + 3] = 255
        }
        return c
      },
      canvasToBlob: async (canvas) => {
        finalBlobCanvas = { width: canvas.width, height: canvas.height, data: new Uint8ClampedArray(canvas._data) }
        return { size: 42_000, type: 'image/png' }
      },
    },
  })

  assert.deepEqual(seenUrls, [apiLogo])
  assert.equal(visibilityDuringToCanvas, 'hidden')
  // DOM dipulihkan sepenuhnya setelah ekspor
  assert.equal(img.src, apiLogo)
  assert.equal(img.style.visibility, '')
  assert.equal(result.filename, 'kwitansi-masjid-al-hidayah-42.png')
  assert.equal(result.width, 1200)
  assert.equal(result.height, 410)
  assert.ok(result.blob.size < 100 * 1024)

  // Keempat sudut luar harus persegi tajam opaque (alpha = 255, tanpa kliping melengkung)
  const w = finalBlobCanvas.width
  const h = finalBlobCanvas.height
  for (const [cx, cy] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) {
    assert.equal(finalBlobCanvas.data[(cy * w + cx) * 4 + 3], 255)
  }
  // Area piksel kotak logo di kiri atas harus terisi piksel emblem hasil rasterisasi (bukan latar putih 255,255,255)
  const scaleX = w / 1200
  const scaleY = h / 410
  const sampleX = Math.round((36 + 27) * scaleX)
  const sampleY = Math.round((28 + 38) * scaleY)
  const idx = (sampleY * w + sampleX) * 4
  assert.equal(finalBlobCanvas.data[idx + 3], 255)
  assert.notEqual(finalBlobCanvas.data[idx + 2], 255)
})

test('createReceiptPng otomatis fallback ke aset masjid-emblem-green.png bila logo kustom gagal dimuat', async () => {
  const brokenApiLogo = '/api/public/files/logo/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  const { sheet, img } = createMockSheet({ logoSrc: brokenApiLogo })
  const attempts = []

  await createReceiptPng({
    sheet,
    date: '15/11/2026',
    number: '7',
    deps: {
      skipFonts: true,
      getFontEmbedCSS: async () => 'data:font/woff2;base64,AA==',
      loadImage: async (url) => {
        attempts.push(url)
        if (url === brokenApiLogo) throw new Error('HTTP 404')
        return { naturalWidth: 640, naturalHeight: 191, _data: new Uint8ClampedArray(16), _pixel: [255, 255, 255] }
      },
      createCanvas: createFakeCanvas,
      toCanvas: async (_node, { width, height, pixelRatio }) => {
        const c = createFakeCanvas(Math.round(width * pixelRatio), Math.round(height * pixelRatio))
        c._data.fill(255)
        return c
      },
      canvasToBlob: async () => ({ size: 30_000, type: 'image/png' }),
    },
  })

  assert.deepEqual(attempts, [brokenApiLogo, DEFAULT_RECEIPT_LOGO_SRC])
  assert.equal(img.src, brokenApiLogo)
})

test('compositeExportImagesOntoCanvas menghitung skala dari dimensi kanvas aktual terhadap sheetRect', () => {
  const target = createFakeCanvas(1200, 550) // 1.25x dari 960x440
  const logoCanvas = createFakeCanvas(254, 76)
  compositeExportImagesOntoCanvas(
    target,
    [{ canvas: logoCanvas, naturalWidth: 640, naturalHeight: 191, box: { x: 320, y: 20, width: 128, height: 38 } }],
    { width: 960, height: 440 }
  )
  assert.equal(target._draws.length, 1)
  const draw = target._draws[0]
  assert.equal(Math.round(draw.dy), Math.round(20 * (550 / 440)))
  assert.equal(Math.round(draw.dh), Math.round(38 * (550 / 440)))
})

test('shareReceiptPngFile menangani shared, AbortError (diam), dan NotAllowedError (fallback unduh)', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })
  const receipt = { number: '15', payer: 'Hamba Allah' }
  try {
    // Kasus 1: share berhasil
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        canShare: () => true,
        share: async () => {},
      },
    })
    assert.equal((await shareReceiptPngFile({ blob, filename: 'kwitansi.png', receipt })).status, 'shared')

    // Kasus 2: dibatalkan pengguna (AbortError) -> diam
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        canShare: () => true,
        share: async () => {
          const err = new Error('User cancelled')
          err.name = 'AbortError'
          throw err
        },
      },
    })
    assert.equal((await shareReceiptPngFile({ blob, filename: 'kwitansi.png', receipt })).status, 'aborted')

    // Kasus 3: NotAllowedError -> fallback ke unduh PNG
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        canShare: () => true,
        share: async () => {
          const err = new Error('Gesture expired')
          err.name = 'NotAllowedError'
          throw err
        },
      },
    })
    assert.equal((await shareReceiptPngFile({ blob, filename: 'kwitansi.png', receipt })).status, 'fallback')
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
  }
})
