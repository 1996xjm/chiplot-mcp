import { directory } from './objects.mjs'
import { randomBytes } from 'node:crypto'
import { CanvasError } from '../connection.mjs'
import manifest from '../registry/manifest.json' with { type: 'json' }

export function capabilities(s) {
  const rule = manifest.pages.find((p) => p.agentRegistered && p.chartType === s.chartType)
  const compatible = s.registryVersion === manifest.hashes[s.chartType]
  return (rule?.approved ?? []).filter((k) =>
    k === 'figureExport' || k === 'dataManagement'
      ? s[k]?.version === 1
      : k === 'layerManagement'
        ? s[k] === true
        : compatible && s[k] === 1,
  )
}
export class Session {
  versions = new Map()
  counters = { T: 0, L: 0, S: 0 }
  names = new Map()
  active = new Map()
  sync(s) {
    if (!s.connected) {
      this.versions.clear()
      this.names.clear()
      this.active.clear()
      this.key = this.base = this.state = this.last = this.preview = this.objects = undefined
      this.history = []
      return
    }
    const key = JSON.stringify([s.connectionId, s.chartType, s.registryVersion, capabilities(s)])
    if (this.key !== key) {
      this.key = key
      this.versions.clear()
      this.names.clear()
      this.last = this.preview = undefined
      this.history = []
    }
    if (!s.sharePreview || this.state?.revision !== s.revision) {
      this.last = undefined
      this.history = []
    }
    if (!s.sharePreview) this.preview = undefined
    this.state = s
    for (const [id, revision] of this.versions)
      if (![s.revision, ...s.versions].includes(revision)) this.versions.delete(id)
    this.base =
      [...this.versions].find(([, rev]) => rev === s.revision)?.[0] ??
      'v_' + randomBytes(16).toString('base64url')
    this.versions.set(this.base, s.revision)
    this.active.clear()
    if (s.sharePreview) {
      for (const [kind, entries] of [
        ['L', s.objectRefs?.layers],
        ['T', s.objectRefs?.tables],
      ]) {
        for (const [id, token] of entries ?? []) this.active.set(this.ref(kind, token), id)
      }
    }
    this.objects = directory(this)
  }
  ref(kind, id) {
    const key = kind + id
    if (!this.names.has(key)) this.names.set(key, kind + ++this.counters[kind])
    return this.names.get(key)
  }
  stamp(base) {
    if (!this.versions.has(base))
      throw new CanvasError('REVISION_EXPIRED', 'Refresh get_canvas. Never replay stale edits.')
    return { connectionId: this.state.connectionId, baseRevision: this.versions.get(base) }
  }
  expand(ref, kind) {
    if (typeof ref === 'string' && ref.startsWith(kind)) {
      if (kind === 'S' && this.state.sharePreview) {
        for (const [token, r] of this.names)
          if (r === ref && token.startsWith('S') && this.objects.source.some((o) => o.ref === ref))
            return token.slice(1)
      }
      if (this.active.has(ref)) return this.active.get(ref)
    }
    throw new CanvasError('REFERENCE_EXPIRED', 'Query current objects before editing.')
  }
  short(id) {
    return [...this.active].find(([, v]) => v === id)?.[0]
  }
  recent() {
    if (
      this.last &&
      Date.now() - this.last.at < 600000 &&
      (!this.last.control.target || this.active.has(this.last.control.target))
    )
      return this.last.control
  }
  // Only handle protocol fields. Never translate user headers, filenames or values.
  output(data) {
    if (!data || typeof data !== 'object') return data
    if (Array.isArray(data)) return data.map((x) => this.output(x))
    const out = { ...data }
    for (const key of ['layerId', 'tableId', 'targetTableId'])
      if (out[key]) out[key] = this.short(out[key]) ?? out[key]
    if (out.sourceIds) out.sourceIds = out.sourceIds.map((id) => this.ref('S', id))
    if (out.sourceId) out.sourceId = this.ref('S', out.sourceId)
    for (const k of [
      'tables',
      'layers',
      'dependencies',
      'affected',
      'sources',
      'applied',
      'issues',
      'dataChanges',
    ])
      if (out[k]) out[k] = this.output(out[k])
    return out
  }
}
