// Test-process-only clock for the synchronous staging operations in createBatch.
// The transport still runs the actual server (including an extracted npm pack).
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import path from 'node:path'
import child from 'node:child_process'

const report = path.join(process.env.CHIPLOT_FIXTURE, 'writes.json')
const batches = []
const write = fs.writeFileSync
let elapsed
for (const name of ['mkdtempSync', 'openSync', 'writeFileSync', 'closeSync', 'rmSync']) {
  const real = fs[name]
  fs[name] = function(...args) {
    if (name === 'mkdtempSync' && String(args[0]).includes('.chiplot-stage-')) elapsed = 0
    if (name==='writeFileSync' && String(args[0]).endsWith('.json')) elapsed=undefined
    if (elapsed === undefined) return real(...args)
    const start = performance.now()
    const result = real(...args)
    elapsed += performance.now() - start
    if (name === 'rmSync' && String(args[0]).includes('.chiplot-stage-')) {
      batches.push(+elapsed.toFixed(3))
      elapsed = undefined
      write(report, JSON.stringify(batches))
    }
    return result
  }
}
const exec = child.execFileSync
child.execFileSync = function(program,args,...rest) {
  if (elapsed===undefined || !args.some(a=>String(a).includes('.chiplot-stage-')) && !rest[0]?.env?.CHIPLOT_SRC)
    return exec(program,args,...rest)
  const start=performance.now()
  const result=exec(program,args,...rest)
  batches.push(+(elapsed+performance.now()-start).toFixed(3))
  elapsed=undefined
  write(report,JSON.stringify(batches))
  return result
}
syncBuiltinESMExports()
