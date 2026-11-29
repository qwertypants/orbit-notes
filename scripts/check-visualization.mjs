import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false } })
await server.listen()
const useWebkit = process.argv.includes('--webkit')
const browser = await (useWebkit ? webkit : chromium).launch()
let checks = 0

async function activate(control) {
  if (useWebkit) {
    await control.focus()
    await control.press('Space')
  } else await control.click()
}

async function checkPair(page) {
  for (const fraction of [0, 0.5, 1]) {
    await page.evaluate(f => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * f), fraction)
    await page.waitForTimeout(100)
    const bounds = await page.locator('.visualization-row').evaluate(row => {
      const circle = row.querySelector('.note-circle').getBoundingClientRect()
      const staff = row.querySelector('.staff-panel').getBoundingClientRect()
      return { top: Math.min(circle.top, staff.top), bottom: Math.max(circle.bottom, staff.bottom),
        circleWidth: circle.width, expectedWidth: Math.min(420, row.getBoundingClientRect().width), staffWidth: staff.width,
        square: Math.abs(circle.width - circle.height), overflow: document.documentElement.scrollWidth > innerWidth, height: innerHeight }
    })
    assert(bounds.top >= -1 && bounds.bottom <= bounds.height + 1, `Pair clipped at scroll ${fraction}: ${JSON.stringify(bounds)}`)
    assert(bounds.square < 1 && !bounds.overflow, 'Circle must remain square without page overflow')
    assert(Math.abs(bounds.circleWidth - bounds.expectedWidth) < 1, 'Ring must retain its original responsive size')
    assert(bounds.staffWidth <= 280, 'Staff must use the compact width')
    checks++
  }
}

try {
  for (const [width, height] of [[620, 670], [759, 670], [760, 670], [875, 590], [956, 670], [1024, 768], [1199, 650]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(server.resolvedUrls.local[0])
    await page.waitForSelector('#note-circle canvas')
    await page.waitForTimeout(600)
    await activate(page.getByRole('button', { name: 'Show staff', exact: true }))
    await page.waitForTimeout(350)
    await checkPair(page)
    for (const topic of ['Chords', 'Fifths', 'Scales']) {
      await activate(page.getByRole('button', { name: topic, exact: true }))
      await page.waitForTimeout(350)
      await checkPair(page)
    }
    await activate(page.locator('.theory-panel summary'))
    await checkPair(page)
    await activate(page.getByRole('button', { name: 'Hide staff', exact: true }))
    await activate(page.getByRole('button', { name: 'Show staff', exact: true }))
    await page.waitForTimeout(350)
    await checkPair(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(350)
    assert.equal(await page.locator('.visualization-row').evaluate(row => getComputedStyle(row).position), 'static')
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(350)
    await checkPair(page)
    assert.deepEqual(errors, [], 'Layout must settle without browser errors')
    console.log(`Verified ${width} × ${height}`)
    await page.close()
  }
  console.log(`Passed ${checks} viewport and scroll checks with ${useWebkit ? 'WebKit keyboard' : 'Chromium pointer'} interaction, plus staff toggles and orientation changes.`)
} finally {
  await browser.close()
  await server.close()
}
