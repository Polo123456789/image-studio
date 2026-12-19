import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('active document runtime restores repository, catalog, files and library through current backup exports', () => {
  const result = JSON.parse(execFileSync('node', ['scripts/document-runtime-harness.mjs'], { encoding: 'utf8', timeout: 20000 }))
  expect(result).toMatchObject({ activeRepository: true, currentArchive: true, briefRestored: true, catalogRestored: true,
    fileRestored: true, libraryRestored: true, reopenedConnection: true, invalidArchiveAtomic: true, temporaryCleaned: true })
})
