import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveDataSource } from '../src/utils/env.js'

test('resolveDataSource default aman ke api saat production build dan mock saat development/test', () => {
  assert.equal(resolveDataSource({ PROD: true }), 'api')
  assert.equal(resolveDataSource({ PROD: true, VITE_DATA_SOURCE: '' }), 'api')
  assert.equal(resolveDataSource({ PROD: false }), 'mock')
  assert.equal(resolveDataSource({}), 'mock')
  assert.equal(resolveDataSource({ PROD: true, VITE_DATA_SOURCE: 'mock' }), 'mock')
  assert.equal(resolveDataSource({ PROD: false, VITE_DATA_SOURCE: 'api' }), 'api')
  assert.throws(() => resolveDataSource({ VITE_DATA_SOURCE: 'invalid' }), /VITE_DATA_SOURCE/)
})
