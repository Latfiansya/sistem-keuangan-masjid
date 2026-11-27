export function resolveDataSource(env = import.meta.env) {
  const configured = env?.VITE_DATA_SOURCE?.trim()
  const resolved = configured || (env?.PROD === true ? 'api' : 'mock')
  if (!['mock', 'api'].includes(resolved)) {
    throw new Error('VITE_DATA_SOURCE harus bernilai mock atau api.')
  }
  return resolved
}

export const dataSource = resolveDataSource(import.meta.env)
export const apiBaseUrl = (import.meta.env?.VITE_API_BASE_URL || '/api').replace(/\/$/, '')
