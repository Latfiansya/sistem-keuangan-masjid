export const DEFAULT_MAX_RECEIPT_PNG_BYTES = 100 * 1024

function defaultCreateCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

// Memotong sudut luar kanvas sesuai radius kurva kartu agar keempat sudut benar-benar transparan (alpha = 0).
export function clipCanvasRoundedRect(sourceCanvas, radiusPx = 20, createCanvas = defaultCreateCanvas) {
  const width = sourceCanvas.width
  const height = sourceCanvas.height
  const target = createCanvas(width, height)
  const ctx = target.getContext('2d')
  const r = Math.max(0, Math.min(radiusPx, Math.floor(Math.min(width, height) / 2)))

  ctx.clearRect(0, 0, width, height)
  if (r === 0) {
    ctx.drawImage(sourceCanvas, 0, 0)
    return target
  }

  ctx.beginPath()
  ctx.moveTo(r, 0)
  ctx.lineTo(width - r, 0)
  ctx.arcTo(width, 0, width, r, r)
  ctx.lineTo(width, height - r)
  ctx.arcTo(width, height, width - r, height, r)
  ctx.lineTo(r, height)
  ctx.arcTo(0, height, 0, height - r, r)
  ctx.lineTo(0, r)
  ctx.arcTo(0, 0, r, 0, r)
  ctx.closePath()
  ctx.fillStyle = '#000000'
  ctx.fill()

  ctx.globalCompositeOperation = 'source-in'
  ctx.drawImage(sourceCanvas, 0, 0)
  ctx.globalCompositeOperation = 'source-over'
  return target
}

// Mengkuantisasi kanal RGB agar ukuran PNG jauh lebih ringan tanpa mengubah transparansi (alpha tetap utuh).
export function quantizeCanvasRgb(sourceCanvas, levels = 32, createCanvas = defaultCreateCanvas) {
  const width = sourceCanvas.width
  const height = sourceCanvas.height
  const target = createCanvas(width, height)
  const srcCtx = sourceCanvas.getContext('2d')
  const dstCtx = target.getContext('2d')
  const imageData = srcCtx.getImageData(0, 0, width, height)
  const data = imageData.data
  const step = 255 / Math.max(1, levels - 1)

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) {
      data[i] = 0
      data[i + 1] = 0
      data[i + 2] = 0
      continue
    }
    data[i] = Math.min(255, Math.max(0, Math.round(Math.round(data[i] / step) * step)))
    data[i + 1] = Math.min(255, Math.max(0, Math.round(Math.round(data[i + 1] / step) * step)))
    data[i + 2] = Math.min(255, Math.max(0, Math.round(Math.round(data[i + 2] / step) * step)))
  }

  dstCtx.putImageData(imageData, 0, 0)
  return target
}

export function defaultCanvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (file) => (file?.size ? resolve(file) : reject(new Error('Gambar PNG gagal dibuat.'))),
      'image/png'
    )
  })
}

function releaseCanvas(canvas) {
  if (!canvas) return
  canvas.width = 0
  canvas.height = 0
}

// Merender & mengompresi kanvas kwitansi menjadi PNG berlatar sudut transparan dengan target ukuran < 100 KB.
export async function optimizeReceiptCanvasToPng(
  renderAtScale,
  {
    radius = 20,
    maxBytes = DEFAULT_MAX_RECEIPT_PNG_BYTES,
    signal,
    createCanvas = defaultCreateCanvas,
    canvasToBlob = defaultCanvasToPngBlob,
    scales = [1.25, 1.0, 0.85],
    quantizeLevels = [null, 48, 32, 24, 16],
  } = {}
) {
  let smallest = null

  for (const pixelRatio of scales) {
    signal?.throwIfAborted?.()
    let rawCanvas = null
    let clippedCanvas = null
    try {
      rawCanvas = await renderAtScale(pixelRatio)
      signal?.throwIfAborted?.()
      const shouldClip = Number(radius) > 0
      clippedCanvas = shouldClip
        ? clipCanvasRoundedRect(rawCanvas, radius * pixelRatio, createCanvas)
        : rawCanvas

      for (const levels of quantizeLevels) {
        signal?.throwIfAborted?.()
        let workingCanvas = clippedCanvas
        let shouldReleaseWorking = false
        if (levels !== null) {
          workingCanvas = quantizeCanvasRgb(clippedCanvas, levels, createCanvas)
          shouldReleaseWorking = true
        }
        try {
          const blob = await canvasToBlob(workingCanvas)
          const result = {
            blob,
            width: workingCanvas.width,
            height: workingCanvas.height,
            pixelRatio,
            quantizedLevels: levels,
          }
          if (!smallest || blob.size < smallest.blob.size) {
            smallest = result
          }
          if (blob.size < maxBytes) {
            return result
          }
        } finally {
          if (shouldReleaseWorking) releaseCanvas(workingCanvas)
        }
      }
    } finally {
      if (clippedCanvas && clippedCanvas !== rawCanvas) releaseCanvas(clippedCanvas)
      releaseCanvas(rawCanvas)
    }
  }

  if (smallest && smallest.blob.size < maxBytes) {
    return smallest
  }
  if (smallest) {
    throw new Error(`Ukuran berkas PNG (${Math.ceil(smallest.blob.size / 1024)} KB) melebihi batas 100 KB.`)
  }
  throw new Error('Gambar PNG gagal dibuat.')
}
