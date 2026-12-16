import { receiptDateToIso } from '../utils/adminReceipt.js'
import { DEFAULT_MAX_RECEIPT_PNG_BYTES, optimizeReceiptCanvasToPng } from '../utils/pngCompressor.js'

const EXPORT_SHEET_WIDTH = 1200
const EXPORT_BORDER_RADIUS = 0
const MAX_LOGO_RASTER_WIDTH = 300
const MAX_LOGO_RASTER_HEIGHT = 300

export const DEFAULT_RECEIPT_LOGO_SRC = `${import.meta.env?.BASE_URL || '/'}assets/masjid-emblem-green.png`

function waitAnimationFrame() {
  if (typeof requestAnimationFrame !== 'function') return Promise.resolve()
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

// Menghitung kotak lukis setara CSS `object-fit: contain` di dalam wadah (boxWidth x boxHeight).
export function computeContainRect(naturalWidth, naturalHeight, boxWidth, boxHeight) {
  if (!(naturalWidth > 0 && naturalHeight > 0 && boxWidth > 0 && boxHeight > 0)) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }
  const scale = Math.min(boxWidth / naturalWidth, boxHeight / naturalHeight)
  const width = naturalWidth * scale
  const height = naturalHeight * scale
  return {
    x: (boxWidth - width) / 2,
    y: (boxHeight - height) / 2,
    width,
    height,
  }
}

function defaultCreateCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

async function loadImageElement(src, { crossOrigin } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (crossOrigin) img.crossOrigin = crossOrigin
    img.decoding = 'sync'
    img.onload = async () => {
      try {
        await img.decode?.().catch(() => {})
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          resolve(img)
        } else {
          reject(new Error('Dimensi gambar logo kosong.'))
        }
      } catch (error) {
        reject(error)
      }
    }
    img.onerror = () => reject(new Error(`Gagal memuat gambar: ${src}`))
    img.src = src
  })
}

async function defaultFetchImageToElement(src, signal) {
  signal?.throwIfAborted?.()
  if (!src) throw new Error('URL gambar logo kosong.')
  if (src.startsWith('data:')) {
    return loadImageElement(src)
  }

  let objectUrl = ''
  try {
    const response = await fetch(src, { credentials: 'same-origin', signal })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} saat memuat gambar logo.`)
    }
    const blob = await response.blob()
    signal?.throwIfAborted?.()
    if (!blob || blob.size === 0) {
      throw new Error('Berkas gambar logo kosong.')
    }
    objectUrl = URL.createObjectURL(blob)
    return await loadImageElement(objectUrl)
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    // Fallback langsung lewat Image element (misalnya bila fetch terhambat namun gambar dapat didekode langsung).
    return loadImageElement(src, { crossOrigin: 'anonymous' })
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}

export function rasterizeImageToPng(image, {
  maxWidth = MAX_LOGO_RASTER_WIDTH,
  maxHeight = MAX_LOGO_RASTER_HEIGHT,
  createCanvas = defaultCreateCanvas,
} = {}) {
  const naturalWidth = Number(image?.naturalWidth || image?.width || 0)
  const naturalHeight = Number(image?.naturalHeight || image?.height || 0)
  if (!(naturalWidth > 0 && naturalHeight > 0)) {
    throw new Error('Gambar logo kwitansi belum termuat penuh.')
  }

  const ratio = Math.min(1, maxWidth / naturalWidth, maxHeight / naturalHeight)
  const targetWidth = Math.max(1, Math.round(naturalWidth * ratio))
  const targetHeight = Math.max(1, Math.round(naturalHeight * ratio))
  const canvas = createCanvas(targetWidth, targetHeight)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high'
  ctx.clearRect(0, 0, targetWidth, targetHeight)
  ctx.drawImage(image, 0, 0, targetWidth, targetHeight)

  let dataUrl = ''
  if (typeof canvas.toDataURL === 'function') {
    dataUrl = canvas.toDataURL('image/png')
  }
  return { canvas, dataUrl, naturalWidth, naturalHeight }
}

// Memuat setiap <img> (dengan fallback otomatis ke aset logo bawaan), merasterisasi ke kanvas PNG,
// memasang data URI PNG agar layout flexbox akurat, dan mengukur kotak koordinatnya relatif terhadap sheet.
export async function prepareExportImages(sheet, {
  signal,
  fallbackSrc = DEFAULT_RECEIPT_LOGO_SRC,
  loadImage = defaultFetchImageToElement,
  createCanvas = defaultCreateCanvas,
} = {}) {
  const images = [...sheet.querySelectorAll('img')]
  const prepared = []
  const restores = []

  try {
    for (const image of images) {
      signal?.throwIfAborted?.()
      const originalAttr = image.getAttribute('src')
      const originalVisibility = image.style?.visibility ?? ''
      const primarySrc = image.currentSrc || image.src || originalAttr || fallbackSrc

      let loadedElement = null
      const candidates = [primarySrc]
      if (fallbackSrc && primarySrc !== fallbackSrc) {
        candidates.push(fallbackSrc)
      }

      for (const candidate of candidates) {
        signal?.throwIfAborted?.()
        try {
          loadedElement = await loadImage(candidate, signal)
          if (loadedElement) break
        } catch (error) {
          if (error?.name === 'AbortError') throw error
        }
      }

      if (!loadedElement && image.complete && image.naturalWidth > 0 && image.naturalHeight > 0) {
        loadedElement = image
      }

      if (!loadedElement) {
        throw new Error('Logo masjid gagal dimuat untuk ekspor PNG.')
      }

      const rasterized = rasterizeImageToPng(loadedElement, { createCanvas })
      restores.push(() => {
        if (image.style) image.style.visibility = originalVisibility
        if (originalAttr === null) image.removeAttribute('src')
        else image.setAttribute('src', originalAttr)
        rasterized.canvas.width = 0
        rasterized.canvas.height = 0
      })

      if (rasterized.dataUrl) {
        image.setAttribute('src', rasterized.dataUrl)
        await image.decode?.().catch(() => {})
      }

      prepared.push({
        image,
        canvas: rasterized.canvas,
        naturalWidth: rasterized.naturalWidth,
        naturalHeight: rasterized.naturalHeight,
      })
    }

    // Tunggu satu frame layout agar lebar flexbox [Logo] | KWITANSI stabil mengikuti logo ter-decode.
    await waitAnimationFrame()
    signal?.throwIfAborted?.()

    const sheetRect = sheet.getBoundingClientRect()
    const entries = prepared.map((item) => {
      const rect = item.image.getBoundingClientRect()
      return {
        ...item,
        box: {
          x: rect.left - sheetRect.left,
          y: rect.top - sheetRect.top,
          width: rect.width,
          height: rect.height,
        },
      }
    })

    return {
      entries,
      sheetRect: {
        width: sheetRect.width || EXPORT_SHEET_WIDTH,
        height: sheetRect.height || 0,
      },
      hideForSvg() {
        for (const entry of entries) {
          if (entry.image.style) entry.image.style.visibility = 'hidden'
        }
      },
      restore() {
        for (const restore of restores) restore()
      },
    }
  } catch (error) {
    for (const restore of restores) restore()
    throw error
  }
}

// Melukis kanvas logo secara deterministik di atas kanvas hasil toCanvas menggunakan skala kanvas aktual terhadap sheetRect.
export function compositeExportImagesOntoCanvas(targetCanvas, entries, sheetRect) {
  if (!entries?.length) return targetCanvas
  const ctx = targetCanvas.getContext('2d')
  if (!ctx) return targetCanvas

  const refWidth = sheetRect?.width > 0 ? sheetRect.width : EXPORT_SHEET_WIDTH
  const refHeight = sheetRect?.height > 0 ? sheetRect.height : targetCanvas.height
  const scaleX = targetCanvas.width / refWidth
  const scaleY = targetCanvas.height / refHeight

  ctx.save()
  ctx.imageSmoothingEnabled = true
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high'

  for (const entry of entries) {
    if (!entry.canvas || !(entry.box.width > 0 && entry.box.height > 0)) continue
    const contain = computeContainRect(
      entry.naturalWidth,
      entry.naturalHeight,
      entry.box.width,
      entry.box.height
    )
    if (!(contain.width > 0 && contain.height > 0)) continue
    const dx = (entry.box.x + contain.x) * scaleX
    const dy = (entry.box.y + contain.y) * scaleY
    const dw = contain.width * scaleX
    const dh = contain.height * scaleY
    ctx.drawImage(entry.canvas, dx, dy, dw, dh)
  }

  ctx.restore()
  return targetCanvas
}

export async function createReceiptPng({ sheet, date, number = '', signal, deps = {} }) {
  if (!sheet?.matches?.('.admin-receipt-document') || !receiptDateToIso(date)) {
    throw new Error('Pratinjau kwitansi belum siap.')
  }
  signal?.throwIfAborted?.()

  let toCanvas = deps.toCanvas
  let getFontEmbedCSS = deps.getFontEmbedCSS
  if (!toCanvas || !getFontEmbedCSS) {
    const htmlToImage = await import('html-to-image')
    toCanvas = toCanvas || htmlToImage.toCanvas
    getFontEmbedCSS = getFontEmbedCSS || htmlToImage.getFontEmbedCSS
  }

  if (!deps.skipFonts) {
    await document.fonts.ready
    const loadedGroups = await Promise.all([
      document.fonts.load('400 16px "Plus Jakarta Sans"'),
      document.fonts.load('600 16px "Plus Jakarta Sans"'),
      document.fonts.load('700 16px "Plus Jakarta Sans"'),
      document.fonts.load('800 32px "Plus Jakarta Sans"'),
    ])
    const fonts = loadedGroups.flat()
    if (!fonts.length || fonts.some((font) => font.status !== 'loaded')) {
      throw new Error('Font kwitansi belum berhasil dimuat.')
    }
  }

  const prepared = await prepareExportImages(sheet, {
    signal,
    fallbackSrc: deps.fallbackSrc ?? DEFAULT_RECEIPT_LOGO_SRC,
    loadImage: deps.loadImage,
    createCanvas: deps.createCanvas,
  })

  try {
    const fontEmbedCSS = await getFontEmbedCSS(sheet)
    if (!fontEmbedCSS.includes('data:')) throw new Error('Font kwitansi gagal disematkan.')
    signal?.throwIfAborted?.()

    const width = EXPORT_SHEET_WIDTH
    const height = Math.ceil(prepared.sheetRect.height || sheet.getBoundingClientRect().height)

    // Sembunyikan sementara <img> di <foreignObject> agar tidak pernah terjadi double-draw / halo;
    // logo dilukis secara pasti via Canvas 2D composite setelah toCanvas selesai.
    prepared.hideForSvg()

    const result = await optimizeReceiptCanvasToPng(
      async (pixelRatio) => {
        const canvas = await toCanvas(sheet, {
          width,
          height,
          pixelRatio,
          backgroundColor: '#ffffff',
          fontEmbedCSS,
          style: { margin: '0', boxShadow: 'none', transform: 'none' },
        })
        if (canvas.width < Math.round(width * pixelRatio) - 1 || canvas.height < Math.round(height * pixelRatio) - 1) {
          canvas.width = 0
          canvas.height = 0
          throw new Error('Resolusi gambar kwitansi tidak mencukupi.')
        }
        const compositeSheetRect = {
          width: prepared.sheetRect.width > 0 ? prepared.sheetRect.width : width,
          height: prepared.sheetRect.height > 0 ? prepared.sheetRect.height : height,
        }
        compositeExportImagesOntoCanvas(canvas, prepared.entries, compositeSheetRect)
        return canvas
      },
      {
        radius: EXPORT_BORDER_RADIUS,
        scales: [1.0, 0.9, 0.85],
        maxBytes: deps.maxBytes ?? Math.min(DEFAULT_MAX_RECEIPT_PNG_BYTES, 98_000),
        signal,
        createCanvas: deps.createCanvas,
        canvasToBlob: deps.canvasToBlob,
      }
    )

    signal?.throwIfAborted?.()
    const filename = number
      ? `kwitansi-masjid-al-hidayah-${String(number).replace(/[^0-9A-Za-z]+/g, '-')}.png`
      : `draft-kwitansi-masjid-al-hidayah-${receiptDateToIso(date)}.png`
    return { blob: result.blob, filename, width: result.width, height: result.height }
  } finally {
    prepared.restore()
  }
}

export function canShareReceiptFile() {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' || typeof File !== 'function') {
    return false
  }
  try {
    const probe = new File([new Uint8Array([0])], 'kwitansi.png', { type: 'image/png' })
    return navigator.canShare({ files: [probe] })
  } catch {
    return false
  }
}

export async function shareReceiptPngFile({ blob, filename, receipt }) {
  if (!canShareReceiptFile()) {
    return { status: 'fallback' }
  }
  const file = new File([blob], filename, { type: 'image/png' })
  if (!navigator.canShare({ files: [file] })) {
    return { status: 'fallback' }
  }
  try {
    const title = receipt?.number
      ? `Kwitansi No. ${receipt.number} — Masjid Al-Hidayah`
      : 'Kwitansi Masjid Al-Hidayah'
    await navigator.share({
      files: [file],
      title,
      text: receipt?.payer ? `Kwitansi infaq atas nama ${receipt.payer}` : title,
    })
    return { status: 'shared' }
  } catch (error) {
    if (error?.name === 'AbortError') {
      return { status: 'aborted' }
    }
    return { status: 'fallback', error }
  }
}
