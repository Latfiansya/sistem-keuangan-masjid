import { getMonthRange, validateReportRange } from '../utils/reportCalculations.js'
import { REPORT_SHEET_LAYOUT } from '../utils/reportPagination.js'

export function getReportExportName(range, format, pageCount) {
  validateReportRange(range)
  if (!['pdf', 'png'].includes(format) || !Number.isInteger(pageCount) || pageCount < 1) throw new Error('Format atau jumlah lembar ekspor tidak valid.')
  const month = range.startDate.slice(0, 7)
  const fullMonth = getMonthRange(month)
  const period = range.startDate === fullMonth.startDate && range.endDate === fullMonth.endDate ? month : `${range.startDate}--${range.endDate}`
  return `laporan-keuangan-masjid-al-hidayah-${period}.${format === 'png' && pageCount > 1 ? 'zip' : format}`
}

export function validateExportSheets(report, pages, sheets) {
  if (report?.status !== 'ready' || !report.summary || !pages.length) throw new Error('Data laporan belum lengkap; ekspor tidak tersedia.')
  const items = pages.flatMap((page) => [...page.income, ...page.expense])
  const ids = items.map((item) => item.id)
  const source = new Map(report.transactions.map((item) => [item.id, item]))
  if (ids.length !== report.transactions.length || new Set(ids).size !== ids.length || items.some((item) => !source.has(item.id) || ['date', 'type', 'description', 'categoryId', 'amount'].some((field) => item[field] !== source.get(item.id)[field]))) throw new Error('Transaksi pratinjau tidak sesuai dengan laporan.')
  if (sheets.length !== pages.length || sheets.some((sheet, index) => {
    const expected = [...pages[index].income, ...pages[index].expense].map((item) => item.id)
    const actual = [...sheet.querySelectorAll('[data-transaction-id]')].map((node) => node.dataset.transactionId)
    return !sheet.matches('.report-sheet') || JSON.stringify(actual) !== JSON.stringify(expected)
  })) throw new Error('Lembar pratinjau belum siap. Buka kembali pratinjau dan coba lagi.')
}

function canvasToPng(canvas, layout) {
  const context = canvas.getContext('2d')
  if (!context || canvas.width < layout.width * 2 - 1 || canvas.height < layout.height * 2 - 1) throw new Error('Resolusi gambar laporan tidak mencukupi.')
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
  let ink = 0
  for (let i = 0; i < pixels.length; i += 64) {
    if (pixels[i + 3] > 0 && Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 240) ink++
  }
  if (ink < 32) throw new Error('Render laporan kosong. Coba lagi setelah font dan aset termuat.')
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob?.size ? resolve(blob) : reject(new Error('Gambar laporan gagal dibuat.')), 'image/png'))
}

export async function createReportExport({ report, pages, sheets, format, signal, onProgress = () => {} }) {
  validateExportSheets(report, pages, sheets)
  const filename = getReportExportName(report.range, format, pages.length)
  return createReportSheetsExport({ sheets, filename, format, signal, onProgress, layout: REPORT_SHEET_LAYOUT, orientation: 'landscape' })
}

export function resolvePdfPageSpec(sheetLayout, baseLayout, orientation) {
  const widthMm = orientation === 'portrait' ? 210 : 297
  const isStandard = Math.abs(sheetLayout.width - baseLayout.width) < 1 && Math.abs(sheetLayout.height - baseLayout.height) < 1
  if (isStandard) {
    return { format: 'a4', orientation, widthMm, heightMm: orientation === 'portrait' ? 297 : 210 }
  }
  const heightMm = Number(((sheetLayout.height / sheetLayout.width) * widthMm).toFixed(2))
  // jsPDF menukar lebar & tinggi bila width > height pada orientasi portrait.
  const pageOrientation = widthMm > heightMm ? 'landscape' : 'portrait'
  return { format: [widthMm, heightMm], orientation: pageOrientation, widthMm, heightMm }
}

// Renderer bersama; template, validasi data dan pagination tetap milik masing-masing laporan.
export async function createReportSheetsExport({ sheets, filename, format, signal, onProgress = () => {}, layout, orientation, getSheetLayout }) {
  if (!sheets?.length || !['pdf', 'png'].includes(format) || !['portrait', 'landscape'].includes(orientation) || !(layout?.width > 0 && layout?.height > 0)) throw new Error('Pengaturan ekspor laporan tidak valid.')
  signal?.throwIfAborted()
  onProgress('Menyiapkan font dan aset laporan…')
  const { toCanvas, getFontEmbedCSS } = await import('html-to-image')
  await document.fonts.ready
  const fonts = await document.fonts.load('600 16px "Plus Jakarta Sans"')
  if (!fonts.length || fonts.some((font) => font.status !== 'loaded')) throw new Error('Font laporan belum berhasil dimuat.')
  await Promise.all(sheets.flatMap((sheet) => [...sheet.querySelectorAll('img')].map((image) => image.decode())))
  const fontEmbedCSS = await getFontEmbedCSS(sheets[0])
  if (!fontEmbedCSS.includes('data:')) throw new Error('Font laporan gagal disematkan ke gambar.')
  signal?.throwIfAborted()
  const JsPDF = format === 'pdf' ? (await import('jspdf')).jsPDF : null
  let pdf = null
  const zip = format === 'png' && sheets.length > 1 ? new (await import('jszip')).default() : null
  let singlePng
  for (const [index, sheet] of sheets.entries()) {
    signal?.throwIfAborted()
    onProgress(`Merender lembar ${index + 1} dari ${sheets.length}…`)
    const sheetLayout = typeof getSheetLayout === 'function' ? getSheetLayout(sheet, index) : layout
    if (!(sheetLayout?.width > 0 && sheetLayout?.height > 0)) {
      throw new Error('Ukuran lembar laporan tidak valid.')
    }
    // Hanya lembar yang dirender. Transform pratinjau dan kontainer scroll tidak ikut.
    let canvas
    try {
      canvas = await toCanvas(sheet, {
        width: sheetLayout.width, height: sheetLayout.height,
        pixelRatio: 2, backgroundColor: '#ffffff', fontEmbedCSS,
        style: { position: 'relative', top: '0', left: '0', transform: 'none', transformOrigin: 'top left', margin: '0', boxShadow: 'none' },
      })
    } catch (cause) { throw new Error('Lembar laporan gagal dirender. Pastikan font dan aset tersedia.', { cause }) }
    try {
      signal?.throwIfAborted()
      const png = await canvasToPng(canvas, sheetLayout)
      const bytes = new Uint8Array(await png.arrayBuffer())
      if (JsPDF) {
        const pageSpec = resolvePdfPageSpec(sheetLayout, layout, orientation)
        if (!pdf) {
          pdf = new JsPDF({ orientation: pageSpec.orientation, unit: 'mm', format: pageSpec.format, compress: true })
        } else {
          pdf.addPage(pageSpec.format, pageSpec.orientation)
        }
        const scale = Math.min(pageSpec.widthMm / canvas.width, pageSpec.heightMm / canvas.height)
        const width = canvas.width * scale
        const height = canvas.height * scale
        pdf.addImage(bytes, 'PNG', (pageSpec.widthMm - width) / 2, (pageSpec.heightMm - height) / 2, width, height, `lembar-${index + 1}`, 'FAST')
      } else if (zip) zip.file(`halaman-${String(index + 1).padStart(2, '0')}.png`, bytes)
      else singlePng = png
    } finally {
      canvas.width = 0
      canvas.height = 0
    }
  }
  onProgress('Menyiapkan berkas unduhan…')
  const blob = pdf ? pdf.output('blob') : zip ? await zip.generateAsync({ type: 'blob', compression: 'STORE' }) : singlePng
  signal?.throwIfAborted()
  if (!blob?.size) throw new Error('Berkas laporan gagal dibuat.')
  return { blob, filename, pageCount: sheets.length }
}

export function downloadReportFile({ blob, filename }) {
  if (!blob?.size) throw new Error('Berkas unduhan kosong.')
  let url
  let link
  try {
    url = URL.createObjectURL(blob)
    link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
  } catch (cause) {
    throw new Error('Unduhan tidak dapat dimulai. Periksa izin unduhan browser.', { cause })
  } finally {
    link?.remove()
    // Memberi browser waktu mengambil Blob, termasuk pada perangkat mobile.
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60000)
  }
}
