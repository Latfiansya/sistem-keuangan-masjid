import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import ReceiptDocument from '../components/ReceiptDocument.jsx'
import { createReceiptPng, DEFAULT_RECEIPT_LOGO_SRC } from './adminReceiptExportService.js'
import { receiptDateToIso } from '../utils/adminReceipt.js'

function waitAnimationFrame() {
  if (typeof requestAnimationFrame !== 'function') return Promise.resolve()
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

// Merender ReceiptDocument secara offscreen sementara lalu menghasilkan berkas PNG siap unduh/bagikan.
export async function exportReceiptDocumentToPng({ receipt, logoSrc = DEFAULT_RECEIPT_LOGO_SRC, signal }) {
  if (!receipt || !receiptDateToIso(receipt.date)) {
    throw new Error('Data kwitansi belum lengkap untuk diunduh.')
  }
  if (receipt.status === 'Dibatalkan') {
    throw new Error(`Kwitansi No. ${receipt.number || 'ini'} sudah dibatalkan sehingga tidak dapat diunduh.`)
  }
  signal?.throwIfAborted?.()

  const host = document.createElement('div')
  host.className = 'admin-receipt-export'
  host.setAttribute('aria-hidden', 'true')
  document.body.appendChild(host)

  const root = createRoot(host)
  try {
    root.render(createElement(ReceiptDocument, { receipt, logoSrc }))
    await waitAnimationFrame()
    await waitAnimationFrame()
    signal?.throwIfAborted?.()

    const sheet = host.firstElementChild
    return await createReceiptPng({
      sheet,
      date: receipt.date,
      number: receipt.number,
      signal,
    })
  } finally {
    root.unmount()
    host.remove()
  }
}
