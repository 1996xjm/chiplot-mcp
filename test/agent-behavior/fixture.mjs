import { Session } from '../../session/revisions.mjs'
import { prepare } from '../../schema/adapter.mjs'
import manifest from '../../registry/manifest.json' with { type: 'json' }
export function fixture(names = ['Treatment', 'Tissue']) {
  const pairs = names.map(() => [crypto.randomUUID(), crypto.randomUUID()])
  const state = {
    connected: true,
    connectionId: crypto.randomUUID(),
    sharePreview: true,
    revision: 8,
    versions: [7, 8],
    chartType: 'barPlot',
    registryVersion: manifest.hashes.barPlot,
    semanticControls: 1,
    relativeChanges: 1,
    objectRegistry: 1,
    structuredTargets: 1,
    agentManagedLayout: 1,
    objectDelta: 1,
    batchControlQuery: 1,
    stableReferences: 1,
    compoundEdit: 1,
    dataManagement: { version: 1 },
    layerManagement: true,
    objectRefs: {
      layers: pairs,
      details: names.map((name, i) => ({
        name,
        kind: 'categoryColorBlock',
        visible: i !== 2,
        legend: i !== 3,
      })),
      tables: [],
      tableDetails: [],
    },
  }
  const s = new Session()
  s.sync(state)
  const run = (name, input) => prepare(name, { base: s.base, ...input }, s, state)
  const edit = (c, more) =>
    run('update_controls', {
      changes: [{ id: 'layer.legend.items.size', op: 'step', value: 1, ...c }],
      ...more,
    })
  return { s, state, run, edit, pairs }
}
