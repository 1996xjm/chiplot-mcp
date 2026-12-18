import assert from 'node:assert/strict'
export async function pixels(page, selector) {
  return page.locator(selector).evaluate(async (c) => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const { width: w, height: h } = c
    const ctx = c.getContext('2d')
    const data = ctx.getImageData(0, 0, w, h).data
    let colored = 0,
      hash = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] && Math.abs(data[i] - data[i + 2]) > 10) colored++
      hash = (Math.imul(hash, 31) + data[i] + data[i + 1] * 5 + data[i + 2] * 23 + data[i + 3] * 97) >>> 0
    }
    return { w, h, colored, hash }
  })
}
export async function heatmapCanvas(s) {
  const before = await pixels(s.page, '#heatmap-canvas')
  assert(before.colored > 10, 'Canvas 无有效色块')
  const target = 'cellCell stylefill-opacity'
  await s.page.evaluate((id) => {
    const input = document.getElementById(id)
    input.value = '0.2'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, target)
  assert.equal(Number((await s.native()).figure.cell['Cell style']['fill-opacity'].value), 0.2)
  await s.page.waitForTimeout(250)
  const after = await pixels(s.page, '#heatmap-canvas')
  assert.notEqual(before.hash, after.hash, 'Canvas 像素未改变')
  return { before, after }
}
