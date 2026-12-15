import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_MAX_RECEIPT_PNG_BYTES,
  clipCanvasRoundedRect,
  optimizeReceiptCanvasToPng,
  quantizeCanvasRgb,
} from '../src/utils/pngCompressor.js'

function createFakeCanvas(width, height, initialPixels = null) {
  const data = initialPixels
    ? new Uint8ClampedArray(initialPixels)
    : new Uint8ClampedArray(width * height * 4)
  let ops = []
  const ctx = {
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    clearRect() { data.fill(0) },
    beginPath() { ops = [] },
    moveTo(x, y) { ops.push(['moveTo', x, y]) },
    lineTo(x, y) { ops.push(['lineTo', x, y]) },
    arcTo(x1, y1, x2, y2, r) { ops.push(['arcTo', x1, y1, x2, y2, r]) },
    closePath() {},
    fill() {
      // Simulasi kliping sudut melengkung: sudut (0,0) tetap transparan bila r > 0.
      const radiusOp = ops.find((item) => item[0] === 'arcTo')
      const r = radiusOp ? radiusOp[5] : 0
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const idx = (y * width + x) * 4
          const inTopLeftCorner = x < r && y < r && ((r - x) ** 2 + (r - y) ** 2 > r ** 2)
          const inTopRightCorner = x >= width - r && y < r && ((x - (width - r)) ** 2 + (r - y) ** 2 > r ** 2)
          const inBottomLeftCorner = x < r && y >= height - r && ((r - x) ** 2 + (y - (height - r)) ** 2 > r ** 2)
          const inBottomRightCorner = x >= width - r && y >= height - r && ((x - (width - r)) ** 2 + (y - (height - r)) ** 2 > r ** 2)
          data[idx + 3] = (inTopLeftCorner || inTopRightCorner || inBottomLeftCorner || inBottomRightCorner) ? 0 : 255
        }
      }
    },
    drawImage(src) {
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
        data[i + 3] = this.globalCompositeOperation === 'source-in' ? Math.min(data[i + 3], src._data[i + 3]) : src._data[i + 3]
      }
    },
    getImageData() { return { data: new Uint8ClampedArray(data), width, height } },
    putImageData(imageData) { data.set(imageData.data) },
  }
  return {
    width,
    height,
    _data: data,
    getContext() { return ctx },
  }
}

test('clipCanvasRoundedRect mempertahankan sudut transparan (alpha = 0) dan area isi opaque', () => {
  const src = createFakeCanvas(20, 20)
  for (let i = 0; i < src._data.length; i += 4) {
    src._data[i] = 10
    src._data[i + 1] = 120
    src._data[i + 2] = 30
    src._data[i + 3] = 255
  }
  const clipped = clipCanvasRoundedRect(src, 6, createFakeCanvas)
  // Sudut (0, 0) wajib alpha = 0
  assert.equal(clipped._data[3], 0)
  // Tengah (10, 10) wajib tetap berisi & alpha = 255
  const centerIdx = (10 * 20 + 10) * 4
  assert.equal(clipped._data[centerIdx + 1], 120)
  assert.equal(clipped._data[centerIdx + 3], 255)
})

test('quantizeCanvasRgb memperkecil variasi RGB sambil menjaga alpha 100% utuh', () => {
  const src = createFakeCanvas(4, 1, [
    12, 127, 249, 255,
    0, 0, 0, 0,
    50, 99, 180, 128,
    255, 255, 255, 255,
  ])
  const quantized = quantizeCanvasRgb(src, 16, createFakeCanvas)
  assert.equal(quantized._data[3], 255)
  assert.equal(quantized._data[7], 0)
  assert.equal(quantized._data[11], 128)
  assert.equal(quantized._data[15], 255)
})

test('optimizeReceiptCanvasToPng memilih kandidat di bawah 100 KB secara adaptif', async () => {
  const result = await optimizeReceiptCanvasToPng(
    async (pixelRatio) => {
      const w = Math.round(100 * pixelRatio)
      const h = 50
      const c = createFakeCanvas(w, h)
      c._data.fill(199)
      for (let i = 3; i < c._data.length; i += 4) c._data[i] = 255
      return c
    },
    {
      radius: 10,
      maxBytes: DEFAULT_MAX_RECEIPT_PNG_BYTES,
      createCanvas: createFakeCanvas,
      scales: [1.25, 1.0],
      quantizeLevels: [null, 32],
      canvasToBlob: async (canvas) => {
        const centerIdx = (Math.floor(canvas.height / 2) * canvas.width + Math.floor(canvas.width / 2)) * 4
        const isQuantized = canvas._data[centerIdx] !== 199
        const fakeSize = isQuantized ? 68 * 1024 : 130 * 1024
        return { size: fakeSize, type: 'image/png' }
      },
    }
  )
  assert.ok(result.blob.size < DEFAULT_MAX_RECEIPT_PNG_BYTES)
  assert.equal(result.pixelRatio, 1.25)
  assert.equal(result.quantizedLevels, 32)
})

test('optimizeReceiptCanvasToPng melewati clipCanvasRoundedRect saat radius <= 0', async () => {
  let extraCanvasCount = 0
  let cornerAlpha = 0
  const result = await optimizeReceiptCanvasToPng(
    async () => {
      const c = createFakeCanvas(40, 20)
      c._data.fill(255)
      return c
    },
    {
      radius: 0,
      maxBytes: DEFAULT_MAX_RECEIPT_PNG_BYTES,
      createCanvas: (w, h) => {
        extraCanvasCount += 1
        return createFakeCanvas(w, h)
      },
      scales: [1.0],
      quantizeLevels: [null],
      canvasToBlob: async (canvas) => {
        cornerAlpha = canvas._data[3]
        return { size: 12_000, type: 'image/png' }
      },
    }
  )
  assert.equal(extraCanvasCount, 0)
  assert.equal(cornerAlpha, 255)
  assert.equal(result.width, 40)
  assert.equal(result.height, 20)
})
