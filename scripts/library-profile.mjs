import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

// Diagnostic only: instrument the actual synchronous fixture entry, then restore
// every wrapper. No production module or persistent representation is changed.
export function profileLibrary(workspace, list) {
  const expected = list()
  const statement = Object.getPrototypeOf(workspace.database.prepare('SELECT 1'))
  const originals = { get: statement.get, all: statement.all, parse: JSON.parse,
    sort: Array.prototype.sort, storeAll: workspace.store.all }
  let active
  const add = (key, elapsed) => {
    const entry = active[key] ||= { calls: 0, milliseconds: 0 }
    entry.calls++
    entry.milliseconds += elapsed
  }
  const timed = (key, fn) => {
    const start = performance.now()
    try { return fn() } finally { add(key, performance.now() - start) }
  }
  for (const method of ['get', 'all']) statement[method] = function (...args) {
    const key = this.source.includes('LEFT JOIN document_variant_order') ? 'metadataSql'
      : this.source.includes('document_variant_order') ? 'ordinalSql'
      : this.source.includes('document_format_order') ? 'formatSql' : 'documentReadSql'
    return timed(key, () => originals[method].apply(this, args))
  }
  JSON.parse = function (...args) { return timed('jsonParse', () => originals.parse.apply(this, args)) }
  Array.prototype.sort = function (...args) { return timed('sorting', () => originals.sort.apply(this, args)) }
  workspace.store.all = () => timed('storeAllInclusive', () => originals.storeAll())
  try {
    const samples = []
    for (let index = 0; index < 20; index++) {
      active = {}
      const start = performance.now()
      const result = list()
      const elapsed = performance.now() - start
      assert.equal(result.totalVersions, 4990)
      assert.deepEqual(result, expected)
      const exclusive = ['metadataSql','ordinalSql','formatSql','documentReadSql','jsonParse','sorting']
        .reduce((sum,key) => sum + (active[key]?.milliseconds || 0), 0)
      if (index < 5) continue
      samples.push({ totalMilliseconds: elapsed, ...active,
        projectionAndOtherMilliseconds: elapsed - exclusive })
    }
    // Use the median whole request, preserving its internally consistent phases.
    originals.sort.call(samples, (a,b) => a.totalMilliseconds - b.totalMilliseconds)
    return { warmupRequests: 5, measuredRequests: 15,
      medianRequest: samples[7],
      note: 'Instrumented times include timer/wrapper overhead. SQL, parse and sort phases are disjoint; storeAllInclusive overlaps read/parse. No persistent cache.' }
  } finally {
    statement.get = originals.get
    statement.all = originals.all
    JSON.parse = originals.parse
    Array.prototype.sort = originals.sort
    workspace.store.all = originals.storeAll
  }
}
