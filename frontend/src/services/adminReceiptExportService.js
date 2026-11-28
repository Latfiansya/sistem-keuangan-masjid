import { receiptDateToIso } from '../utils/adminReceipt.js'
import { DEFAULT_MAX_RECEIPT_PNG_BYTES, optimizeReceiptCanvasToPng } from '../utils/pngCompressor.js'

const EXPORT_SHEET_WIDTH = 960
const EXPORT_BORDER_RADIUS = 20

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Gagal membaca aset gambar kwitansi.'))
    reader.readAsDataURL(blob)
  })
}

async function waitForImageReady(image) {
  if (!image.complete) {
    await new Promise((resolve) => {
      image.addEventListener('load', resolve, { once: true })
      image.addEventListener('error', resolve, { once: true })
    })
  }
  if (image.naturalWidth === 0) {
    const fallbackSrc = `${import.meta.env.BASE_URL}assets/masjid-logo.webp`
    if (image.getAttribute('src') !== fallbackSrc) {
      image.setAttribute('src', fallbackSrc)
      await new Promise((resolve) => {
        image.addEventListener('load', resolve, { once: true })
        image.addEventListener('error', resolve, { once: true })
      })
    }
  }
  await image.decode?.().catch(() => {})
}

// Memastikan gambar logo termuat penuh & ter-inline data URI sebelum html-to-image membaca SVG clone.
async function prepareExportImages(sheet, signal) {
  const images = [...sheet.querySelectorAll('img')]
  const restores = []

  for (const image of images) {
    signal?.throwIfAborted?.()
    await waitForImageReady(image)
    const originalAttr = image.getAttribute('src') || ''
    const resolvedSrc = image.currentSrc || image.src || ''
    if (!resolvedSrc || resolvedSrc.startsWith('data:')) continue
    try {
      const response = await fetch(resolvedSrc, { signal })
      if (!response.ok) continue
      const blob = await response.blob()
      const dataUrl = await blobToDataUrl(blob)
      if (dataUrl) {
        image.setAttribute('src', dataUrl)
        await image.decode?.().catch(() => {})
        restores.push(() => image.setAttribute('src', originalAttr))
      }
    } catch (error) {
      if (error?.name === 'AbortError') throw error
    }
  }

  return () => {
    for (const restore of restores) restore()
  }
}

export async function createReceiptPng({ sheet, date, number = '', signal }) {
  if (!sheet?.matches('.admin-receipt-document') || !receiptDateToIso(date)) {
    throw new Error('Pratinjau kwitansi belum siap.')
  }
  signal?.throwIfAborted()
  const { toCanvas, getFontEmbedCSS } = await import('html-to-image')
  await document.fonts.ready
  const fonts = await document.fonts.load('600 16px "Plus Jakarta Sans"')
  if (!fonts.length || fonts.some((font) => font.status !== 'loaded')) {
    throw new Error('Font kwitansi belum berhasil dimuat.')
  }
  const restoreImages = await prepareExportImages(sheet, signal)
  try {
    const fontEmbedCSS = await getFontEmbedCSS(sheet)
    if (!fontEmbedCSS.includes('data:')) throw new Error('Font kwitansi gagal disematkan.')
    signal?.throwIfAborted()

    const width = EXPORT_SHEET_WIDTH
    const height = Math.ceil(sheet.getBoundingClientRect().height)
    const result = await optimizeReceiptCanvasToPng(
      async (pixelRatio) => {
        const canvas = await toCanvas(sheet, {
          width,
          height,
          pixelRatio,
          backgroundColor: null,
          fontEmbedCSS,
          style: { margin: '0', boxShadow: 'none', transform: 'none' },
        })
        if (canvas.width < Math.round(width * pixelRatio) - 1 || canvas.height < Math.round(height * pixelRatio) - 1) {
          canvas.width = 0
          canvas.height = 0
          throw new Error('Resolusi gambar kwitansi tidak mencukupi.')
        }
        return canvas
      },
      {
        radius: EXPORT_BORDER_RADIUS,
        maxBytes: DEFAULT_MAX_RECEIPT_PNG_BYTES,
        signal,
      }
    )

    signal?.throwIfAborted()
    const filename = number
      ? `kwitansi-masjid-al-hidayah-${number.replace(/[^0-9A-Za-z]+/g, '-')}.png`
      : `draft-kwitansi-masjid-al-hidayah-${receiptDateToIso(date)}.png`
    return { blob: result.blob, filename, width: result.width, height: result.height }
  } finally {
    restoreImages()
  }
}
