import { startClient } from './client.mjs'
import { createHash } from 'node:crypto'
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { measure, definitions } from './metrics.mjs'
import { guide } from '../registry/directory.mjs'
import { chartSpecs } from '../charts.mjs'
import pkg from '../package.json' with { type: 'json' }
import manifest from '../registry/manifest.json' with { type: 'json' }
import assert from 'node:assert/strict'

const folder = 'coverage-report'
const { client, call } = await startClient(undefined, undefined, { internal: false })
try {
  const sdk = await definitions(client)
  const { tools } = await client.listTools()
  const digest = (t) => createHash('sha256').update(JSON.stringify(t)).digest('hex')
  const pack = folder + '/package/chiplot-mcp-' + pkg.version + '.tgz'
  const packed = existsSync(pack)
    ? JSON.parse(execFileSync('tar', ['-xOf', pack, 'package/package.json'])).version
    : null
  const guides = Object.fromEntries(chartSpecs.map((s) => [s.chartType, measure(guide(s))]))
  const read = (f) => (existsSync(f) ? JSON.parse(readFileSync(f)) : null)
  const embedded = read(folder + '/embedded-' + pkg.version + '.json')
  const captured = read(process.argv[2] ?? folder + '/client-snapshot.json')
  const names = tools.map((t) => t.name)
  const web = embedded?.webVersion
  const report = {
    source: pkg.version,
    package: packed,
    sdk,
    protocol: 3,
    schemaVersion: 4,
    semanticVersion: 3,
    hashes: manifest.hashes,
    tools: names,
    schemaDigest: digest(tools),
    guides,
    webSample: web ?? null,
    clientSnapshot: captured,
    missing: captured ? names.filter((n) => !captured.names.includes(n)) : null,
  }
  mkdirSync(folder, { recursive: true })
  writeFileSync(folder + '/compatibility.json', JSON.stringify(report, null, 2))
  console.log({
    version: pkg.version,
    packed,
    web,
    tools: names.length,
    sdk: sdk.version,
    schema: report.schemaDigest,
    instructions: sdk.instructions,
    definitions: sdk.list,
    guides,
    missing: report.missing,
  })
  if (report.missing?.length)
    console.warn('Reload the client tool list. The saved client sample differs from the SDK.')
  assert.equal(sdk.version, pkg.version)
  if (packed) assert.equal(packed, pkg.version)
  assert.equal(names.length, 14)
  assert(
    sdk.list.tokens <= 3500 &&
      sdk.list.bytes <= 14500 &&
      sdk.instructions.bytes <= 1500 &&
      sdk.instructions.tokens <= 300,
  )
  for (const g of Object.values(guides)) assert(g.tokens <= 200)
  const old = await call('update_controls', { baseRevision: 0, changes: [] })
  assert(old.isError && old.content[0].text.includes('0.4.13'))
} finally {
  await client.close()
}
