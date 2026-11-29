import { apiBaseUrl } from './env.js'

function createNonJsonError(response, { isUpload = false } = {}) {
  if (isUpload && response.status === 413) {
    return new Error('Ukuran berkas melebihi batas maksimum.')
  }
  if (response.status >= 502 && response.status <= 504) {
    return new Error(`Server API sedang tidak tersedia (HTTP ${response.status}). Periksa apakah backend berjalan.`)
  }
  if (!response.ok) {
    return new Error(`Permintaan ke API gagal (HTTP ${response.status}). Pastikan backend berjalan dengan versi terbaru.`)
  }
  return new Error('Respons API bukan JSON yang valid.')
}

async function parseJsonPayload(response, options) {
  let rawText = ''
  try {
    rawText = await response.text()
  } catch {
    throw createNonJsonError(response, options)
  }
  if (!rawText || !rawText.trim()) {
    throw createNonJsonError(response, options)
  }
  try {
    return JSON.parse(rawText)
  } catch {
    throw createNonJsonError(response, options)
  }
}

/**
 * Helper permintaan HTTP JSON terpusat untuk mode API (`VITE_DATA_SOURCE=api`).
 * Otomatis menyertakan cookie sesi (`credentials: 'include'`) dan membaca envelope proyek.
 */
export async function apiRequest(path, { method = 'GET', body, signal } = {}) {
  signal?.throwIfAborted()

  const headers = {}
  const init = {
    method,
    credentials: 'include',
    signal,
    headers,
  }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }

  let response
  try {
    response = await fetch(`${apiBaseUrl}${path}`, init)
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') throw error
    throw new Error('Tidak dapat terhubung ke API. Periksa apakah backend berjalan.')
  }

  const payload = await parseJsonPayload(response)

  if (!response.ok || !payload?.success) {
    const error = new Error(payload?.error?.message || 'Permintaan ke API gagal.')
    error.status = response.status
    error.code = payload?.error?.code || null
    throw error
  }

  return payload.data
}

/**
 * Mengunggah satu berkas gambar sebagai body biner (bukan multipart) ke API pengurus.
 */
export async function apiUpload(path, file, { signal } = {}) {
  signal?.throwIfAborted()
  let response
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      method: 'PUT',
      credentials: 'include',
      signal,
      headers: { 'Content-Type': file.type },
      body: file,
    })
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') throw error
    throw new Error('Tidak dapat terhubung ke API. Periksa apakah backend berjalan.')
  }
  const payload = await parseJsonPayload(response, { isUpload: true })
  if (!response.ok || !payload?.success) {
    const error = new Error(payload?.error?.message || 'Unggah berkas gagal.')
    error.status = response.status
    error.code = payload?.error?.code || null
    throw error
  }
  return payload.data
}
