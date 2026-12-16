const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const MAX_IMAGE_DIMENSION = 16_384
const MAX_JPEG_TRAILING_PADDING = 4

const PNG_BIT_DEPTHS_BY_COLOR_TYPE = {
  0: new Set([1, 2, 4, 8, 16]),
  2: new Set([8, 16]),
  3: new Set([1, 2, 4, 8]),
  4: new Set([8, 16]),
  6: new Set([8, 16]),
}

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3,
  0xc5, 0xc6, 0xc7,
  0xc9, 0xca, 0xcb,
  0xcd, 0xce, 0xcf,
])

function isValidDimension(width, height) {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= MAX_IMAGE_DIMENSION &&
    height <= MAX_IMAGE_DIMENSION
  )
}

function isValidPng(buffer) {
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return false

  let offset = 8
  let chunkIndex = 0
  let hasIhdr = false
  let hasIdat = false

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    if (length > 0x7fffffff || offset + 12 + length > buffer.length) return false

    const type = buffer.toString('ascii', offset + 4, offset + 8)
    if (!/^[A-Za-z]{4}$/.test(type)) return false

    const dataOffset = offset + 8
    if (chunkIndex === 0) {
      if (type !== 'IHDR' || length !== 13) return false
      const width = buffer.readUInt32BE(dataOffset)
      const height = buffer.readUInt32BE(dataOffset + 4)
      const bitDepth = buffer[dataOffset + 8]
      const colorType = buffer[dataOffset + 9]
      const compression = buffer[dataOffset + 10]
      const filter = buffer[dataOffset + 11]
      const interlace = buffer[dataOffset + 12]
      const allowedDepths = PNG_BIT_DEPTHS_BY_COLOR_TYPE[colorType]
      if (
        !isValidDimension(width, height) ||
        !allowedDepths?.has(bitDepth) ||
        compression !== 0 ||
        filter !== 0 ||
        (interlace !== 0 && interlace !== 1)
      ) {
        return false
      }
      hasIhdr = true
    } else if (type === 'IHDR') {
      return false
    } else if (type === 'IDAT') {
      if (length > 0) hasIdat = true
    } else if (type === 'IEND') {
      return hasIhdr && hasIdat && length === 0 && offset + 12 === buffer.length
    }

    offset += 12 + length
    chunkIndex += 1
  }

  return false
}

function isOnlyJpegTrailingPadding(buffer, startOffset) {
  const remaining = buffer.length - startOffset
  if (remaining > MAX_JPEG_TRAILING_PADDING) return false
  for (let index = startOffset; index < buffer.length; index += 1) {
    if (buffer[index] !== 0x00 && buffer[index] !== 0xff) return false
  }
  return true
}

function isValidJpeg(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return false

  let offset = 2
  let hasSof = false
  let hasSos = false

  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) return false
    while (offset < buffer.length && buffer[offset] === 0xff) offset += 1
    if (offset >= buffer.length) return false

    const marker = buffer[offset]
    offset += 1

    if (marker === 0x00 || marker === 0xd8) return false
    if (marker === 0xd9) {
      return hasSof && hasSos && isOnlyJpegTrailingPadding(buffer, offset)
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue
    }

    if (offset + 2 > buffer.length) return false
    const segmentLength = buffer.readUInt16BE(offset)
    if (segmentLength < 2 || offset + segmentLength > buffer.length) return false

    if (JPEG_SOF_MARKERS.has(marker)) {
      if (segmentLength < 8) return false
      const height = buffer.readUInt16BE(offset + 3)
      const width = buffer.readUInt16BE(offset + 5)
      if (!isValidDimension(width, height)) return false
      hasSof = true
    }

    offset += segmentLength

    if (marker === 0xda) {
      hasSos = true
      let foundNextMarker = false
      while (offset < buffer.length) {
        if (buffer[offset] !== 0xff) {
          offset += 1
          continue
        }
        while (offset < buffer.length && buffer[offset] === 0xff) offset += 1
        if (offset >= buffer.length) return false
        const nextByte = buffer[offset]
        offset += 1
        if (nextByte === 0x00 || (nextByte >= 0xd0 && nextByte <= 0xd7)) {
          continue
        }
        if (nextByte === 0xd9) {
          return hasSof && isOnlyJpegTrailingPadding(buffer, offset)
        }
        // Mundur ke byte 0xFF tepat sebelum marker berikutnya (mis. progressive JPEG).
        offset -= 2
        foundNextMarker = true
        break
      }
      if (!foundNextMarker) return false
    }
  }

  return false
}

function isValidWebp(buffer) {
  if (buffer.length < 20) return false
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
    return false
  }

  const riffSize = buffer.readUInt32LE(4)
  if (riffSize < 12 || riffSize + 8 !== buffer.length) return false

  let offset = 12
  let hasImageChunk = false

  while (offset + 8 <= buffer.length) {
    const fourCC = buffer.toString('ascii', offset, offset + 4)
    if (!/^[\x20-\x7e]{4}$/.test(fourCC)) return false

    const chunkSize = buffer.readUInt32LE(offset + 4)
    const dataOffset = offset + 8
    const paddedSize = chunkSize + (chunkSize & 1)
    if (dataOffset + paddedSize > buffer.length) return false

    if (fourCC === 'VP8 ') {
      if (chunkSize < 10) return false
      const isKeyFrame = (buffer[dataOffset] & 0x01) === 0
      if (
        !isKeyFrame ||
        buffer[dataOffset + 3] !== 0x9d ||
        buffer[dataOffset + 4] !== 0x01 ||
        buffer[dataOffset + 5] !== 0x2a
      ) {
        return false
      }
      const width = buffer.readUInt16LE(dataOffset + 6) & 0x3fff
      const height = buffer.readUInt16LE(dataOffset + 8) & 0x3fff
      if (!isValidDimension(width, height)) return false
      hasImageChunk = true
    } else if (fourCC === 'VP8L') {
      if (chunkSize < 5 || buffer[dataOffset] !== 0x2f) return false
      const bits = buffer.readUInt32LE(dataOffset + 1)
      const width = (bits & 0x3fff) + 1
      const height = ((bits >> 14) & 0x3fff) + 1
      if (!isValidDimension(width, height)) return false
      hasImageChunk = true
    } else if (fourCC === 'VP8X') {
      if (chunkSize !== 10) return false
      const width = 1 + buffer.readUIntLE(dataOffset + 4, 3)
      const height = 1 + buffer.readUIntLE(dataOffset + 7, 3)
      if (!isValidDimension(width, height)) return false
      hasImageChunk = true
    }

    offset = dataOffset + paddedSize
  }

  return hasImageChunk && offset === buffer.length
}

// Memvalidasi format dan struktur biner penuh PNG, JPEG, atau WebP (menolak fake header & trailing polyglot).
export function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null
  if (isValidPng(buffer)) return 'image/png'
  if (isValidJpeg(buffer)) return 'image/jpeg'
  if (isValidWebp(buffer)) return 'image/webp'
  return null
}
