import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { plain, set, layered, block, temperature } from '../fixtures/bar.mjs'
import { privateResult } from './scenarios.mjs'

const anchor = value => set('yAxis','Text style','text-anchor',value)
const side = value => set('yAxis','Axis','position-type',value)
const formats = ['svg','png','transparent_png','jpg']
const batch = formats.map(format => format==='svg' ? {format} : {format,dpi:300})
const fileIds = formats.map(f=>'export.'+f.replace('_','-'))

async function verifyAnchor(s, expected, mode) {
  const current = await s.get('get_controls',{tab:'yAxis',group:'Text style',field:'text-anchor'})
  const control=current.controls[0]
  assert.equal(control.mode,mode)
  assert.equal(control.value,expected)
  assert.deepEqual(control.options,['auto','start','middle','end'])
  const native=(await s.native()).figure.yAxis['Text style']['text-anchor']
  assert.equal(native.anchorMode,mode)
  assert.equal(native.optionList[native.value],expected)
  const values=await s.page.locator('#svg #yAxis .tick text').evaluateAll(nodes=>nodes.map(el=>{
    const {x,width}=el.getBBox()
    return [getComputedStyle(el).textAnchor, x/width]
  }))
  assert(values.length)
  for(const [actual,x] of values) {
    assert.equal(actual,expected)
    assert(Math.abs(x-({start:0,middle:-.5,end:-1})[expected])<.12, 'tick geometry: '+x)
  }
}

export async function exportFiles(s,outputs=batch) {
  const {revision,connectionId}=s.meta
  const r=await s.invoke('export_figure',{baseRevision:revision,outputs,fileName:'七天气温'})
  assert.equal(r.structuredContent.revision,revision)
  assert.equal(r.structuredContent.connectionId,connectionId)
  const files=r.structuredContent.files
  assert.equal(files.length,outputs.length)
  assert.equal(new Set(files.map(f=>f.path)).size,outputs.length)
  for(const [i,f] of files.entries()) {
    assert.deepEqual(r.content[i],{type:'text',text:f.path})
    const b=await readFile(f.path)
    assert.equal(b.length,f.bytes)
    assert.equal(f.format,outputs[i].format)
    assert(!b.includes(connectionId) && !b.includes('#chiplot=') && !b.includes('originalData'))
    if(f.format==='svg') {
      const attrs=await s.page.evaluate(xml=>{
        const svg=new DOMParser().parseFromString(xml,'image/svg+xml').documentElement
        return [svg.localName,svg.getAttribute('viewBox'),svg.querySelectorAll('rect,path,circle,line').length]
      },b.toString())
      assert(attrs[0]==='svg' && attrs[1] && attrs[2]>2)
      f.svg=b.toString()
      continue
    }
    if(f.dpi) {
      if(f.format==='jpg') {
        const index=b.indexOf('JFIF\0')
        assert(index>0 && b[index+7]===1)
        assert.equal(b.readUInt16BE(index+8),f.dpi)
        assert.equal(b.readUInt16BE(index+10),f.dpi)
      } else {
        const index=b.indexOf('pHYs')
        assert(index>0 && b[index+12]===1)
        for(const off of [4,8]) assert(Math.abs(b.readUInt32BE(index+off)*.0254-f.dpi)<1)
      }
    }
    const stats=await s.page.evaluate(async b64=>{
      const img=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))]))
      const c=document.createElement('canvas')
      c.width=img.width;c.height=img.height
      const ctx=c.getContext('2d')
      ctx.drawImage(img,0,0)
      const p=ctx.getImageData(0,0,c.width,c.height).data
      let ink=0,transparent=0,blue=0
      for(let i=0;i<p.length;i+=4) {
        if(!p[i+3]) transparent++
        else if(Math.min(p[i],p[i+1],p[i+2])<200) ink++
        if(p[i+2]-p[i]>50 && p[i+3]>180) blue++
      }
      return {width:img.width,height:img.height,ink,transparent,blue}
    },b.toString('base64'))
    assert.equal(stats.width,f.width)
    assert.equal(stats.height,f.height)
    assert(stats.ink>100)
    assert.equal(stats.transparent>0,f.format==='transparent_png')
    f.stats=stats
  }
  return files
}

export function exportChecks(s,r,opt) {
  if(opt.quick) return []
  const check=(id,related,run)=>['file.'+id,'operation','actions',related,run]
  return [
    ['svg.axisAnchor','render','controls',[anchor().path],async()=>{
      await s.draw(plain(undefined,[anchor('auto')]))
      await verifyAnchor(s,'end','auto')
      await s.change([side('right')])
      await verifyAnchor(s,'start','auto')
      await s.change([anchor('start')])
      await s.change([side('left')])
      await verifyAnchor(s,'start','manual')
      await s.change([anchor('middle'),side('right')])
      await s.change([set('yAxis','Text style','rotate',45),set('yAxis','Text style','fill','#345678')])
      await verifyAnchor(s,'middle','manual')
      const saved=await s.save(), v=s.meta.revision
      await s.draw(plain(temperature))
      await verifyAnchor(s,'middle','manual')
      await s.change([side('left'),anchor('auto')])
      await verifyAnchor(s,'end','auto')
      await s.edit('restore_revision',{revision:v})
      await verifyAnchor(s,'middle','manual')
      await s.draw({drawingFile:saved.drawingFile})
      await verifyAnchor(s,'middle','manual')
      const target=saved.drawing.figureData.yAxis['Text style']['text-anchor']
      delete target.anchorMode
      for(const [value,expected,mode] of [[0,'start','auto'],[2,'end','manual'],[8,'start','auto']]) {
        target.value=value
        await writeFile(s.folder+'/legacy.json',JSON.stringify(saved.drawing))
        await s.draw({drawingFile:'legacy.json'})
        await verifyAnchor(s,expected,mode)
      }
      const select=s.page.locator('select[id="yAxisText styletext-anchor"]')
      for(const [val,text,mode] of [['1','middle','manual'],['auto','start','auto']]) {
        await select.evaluate((el,val)=>{el.value=val;el.dispatchEvent(new Event('change',{bubbles:true}))},val)
        await verifyAnchor(s,text,mode)
      }
    }],
    check('formats',fileIds,async details=>{
      await s.draw(plain(temperature,[anchor('middle'), set('bar','Pure color','fill','#3456ab')]))
      const before=await s.native()
      const files=await exportFiles(s)
      assert(files[0].svg.includes('text-anchor="middle"') && files[0].svg.includes('12月10日'))
      for(const f of files.slice(1)) assert(f.stats.blue>200)
      assert.deepEqual(await s.native(),before)
      details.bytes=files.map(f=>f.bytes)
    }),
    check('dimensions',['export.resolution'],async()=>{
      await s.draw(plain(undefined,['width','height'].map((k,i)=>set('canvas','Canvas scale',k,[80,60][i],'mm'))))
      const files=await exportFiles(s,[...[96,150,300,600].map(dpi=>({format:'png',dpi})),
        ...[1,2,3,4].map(scale=>({format:'jpg',scale}))])
      assert.deepEqual(files.map(f=>[f.width,f.height]),[[302,227],[472,354],[945,709],[1890,1417],
        [302,227],[605,454],[907,680],[1209,907]])
    }),
    check('layers',fileIds,async()=>{
      await s.draw({...layered('y'),layers:[block('Treatment'),block('Tissue')]})
      await s.change([anchor('middle')])
      const first=await exportFiles(s)
      assert(first[0].svg.includes('color-block-rect-color-block-of-yAxis-'))
      const {drawingFile}=await s.save()
      await s.draw({drawingFile})
      const restored=await exportFiles(s)
      assert.deepEqual(restored.slice(1).map(f=>f.stats),first.slice(1).map(f=>f.stats))
    }),
    check('safety',[],async()=>{
      await s.draw(plain())
      const baseRevision=s.meta.revision
      for(const args of [{fileName:'../x'},{fileName:'/tmp/x'},{fileName:'CON'},{outputs:[{format:'eps'}]},
        {outputs:[{format:'pdf'}]},{outputs:[{format:'png',scale:2,dpi:96}]},{outputs:[{format:'svg',dpi:300}]},
        {baseRevision:baseRevision-1}]) assert((await s.request('export_figure',{baseRevision,outputs:batch,...args})).isError)
      // A live fill URL on the root makes Chrome itself load the resource before
      // export. Keep the same unsafe paint in an unmatched CSS rule inside the SVG.
      await s.page.evaluate(()=>{
        const style=document.createElementNS('http://www.w3.org/2000/svg','style')
        style.id='unsafe-export-fixture'
        style.textContent='#never-instantiated {fill:url(https://example.invalid/resource)}'
        document.querySelector('#svg').append(style)
      })
      try {
        const error=await s.request('export_figure',{baseRevision,outputs:batch})
        assert.equal(error.structuredContent.code,'EXPORT_RESOURCE_UNAVAILABLE')
      } finally { await s.page.evaluate(()=>document.querySelector('#unsafe-export-fixture').remove()) }
      assert.equal((await s.get('get_canvas')).revision,baseRevision)
    })
  ]
}

export async function privateExport(s) {
  const result=await s.invoke('export_figure',{baseRevision:s.meta.revision,outputs:[{format:'png'}]})
  privateResult(result)
  assert.equal(result.structuredContent.sharePreview,false)
  assert.deepEqual(Object.keys(result.structuredContent.files[0]),['path'])
  assert((await readFile(result.content[0].text)).length>100)
}
