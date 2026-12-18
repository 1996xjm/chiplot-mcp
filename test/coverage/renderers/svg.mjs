import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

export const geometry = (page, selector) =>
  page.locator('#svg ' + selector).evaluateAll((nodes) =>
    nodes.map((e) => {
      const box = e.getBoundingClientRect(),
        style = getComputedStyle(e)
      return {
        x: box.x,
        y: box.y,
        w: box.width,
        h: box.height,
        fill: style.fill,
        stroke: style.stroke,
        line: parseFloat(style.strokeWidth),
        font: style.fontFamily,
        size: parseFloat(style.fontSize),
        text: e.textContent,
        transform: e.getAttribute('transform'),
        visible: !!e.getClientRects().length && style.visibility === 'visible' && Number(style.opacity) > 0,
      }
    }),
  )
export function expectFill(bars, color) {
  assert(bars.length > 0 && bars.every((b) => b.visible && b.fill === color), '柱体实际填充颜色不匹配')
}
export async function png(page, result) {
  assert.equal(result.content.length, 1)
  const data = result.content[0].data
  const size = await page.evaluate(async (value) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + value
    await image.decode()
    const c = document.createElement('canvas')
    c.width = 64
    c.height = 64
    const ctx = c.getContext('2d')
    ctx.drawImage(image, 0, 0, 64, 64)
    return [
      image.width,
      image.height,
      new Set(new Uint32Array(ctx.getImageData(0, 0, 64, 64).data.buffer)).size,
      document.querySelector('.version img')?.src === image.src,
    ]
  }, data)
  assert(Math.max(size[0], size[1]) === 1024 && size[2] > 1 && size[3], '预览尺寸、内容或版本不匹配 ' + size)
}
export async function screenshot(s, r, name) {
  const page = s.page
  await page.evaluate(() => document.fonts.ready)
  const file = r.entry.key + '-' + name + '.png'
  const actual = await page
    .locator('#svg')
    .screenshot({ animations: 'disabled', style: '.agent-dock {visibility:hidden!important}' })
  // Keep the original automatic layout reference for the 0.4.12 fixture.
  const env = [process.platform, process.arch, ...(name.startsWith('layers-') ? ['explicit'] : []), s.version].join('-')
  const item = { file, env, result: 'candidate' }
  r.images.push(item)
  for (const sub of ['actual', 'expected', 'diff'])
    await mkdir(path.join(r.output, 'screenshots', sub), { recursive: true })
  const dest = (sub) => path.join(r.output, 'screenshots', sub, file)
  await writeFile(dest('actual'), actual)
  const expected = await readFile(path.join(r.baseline, 'screenshots', env, file)).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (!expected) return
  await writeFile(dest('expected'), expected)
  const result = await page.evaluate(
    async (data) => {
      const images = await Promise.all(
        data.map(async (src) => {
          const img = new Image()
          img.src = 'data:image/png;base64,' + src
          await img.decode()
          return img
        }),
      )
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(...images.map((i) => i.width))
      canvas.height = Math.max(...images.map((i) => i.height))
      const { width: w, height: h } = canvas,
        ctx = canvas.getContext('2d', { willReadFrequently: true })
      const [a, b] = images.map((img) => {
        ctx.clearRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0)
        return ctx.getImageData(0, 0, w, h).data
      })
      const diff = ctx.createImageData(w, h)
      let count = 0
      for (let i = 0; i < a.length; i += 4)
        if ([0, 1, 2, 3].some((k) => Math.abs(a[i + k] - b[i + k]) > 12)) {
          diff.data[i] = diff.data[i + 3] = 255
          count++
        }
      ctx.putImageData(diff, 0, 0)
      return {
        ratio: count / (w * h),
        same: images.every((i) => i.width === w && i.height === h),
        data: canvas.toDataURL().split(',')[1],
      }
    },
    [expected, actual].map((b) => b.toString('base64')),
  )
  await writeFile(dest('diff'), Buffer.from(result.data, 'base64'))
  item.ratio = result.ratio
  item.result = result.same && item.ratio <= 0.001 ? 'passed' : 'failed'
  assert.equal(item.result, 'passed', '截图差异 ' + name)
}
