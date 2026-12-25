import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'
import { clickInFrame, frameBox, framePoint } from './html-deck-lib'

// a fixed 1920x1080 deck with its own slide keys, a card to select and resize, and one searchable word
const SOURCE = `<!doctype html>
<html>
<head>
<style>
body{margin:0;font-family:sans-serif}
.deck{position:absolute;inset:0;overflow:hidden}
.slide{position:absolute;left:0;top:0;width:1920px;height:1080px;padding:60px;box-sizing:border-box;opacity:0;visibility:hidden}
.slide.active{opacity:1;visibility:visible}
.s1{background:#fde68a}.s2{background:#bfdbfe}.s3{background:#bbf7d0}.s4{background:#fecaca}
h1{font-size:96px;margin:0 0 24px}
p{font-size:32px;margin:0 0 24px}
.card{width:400px;height:160px;background:#f59e0b}
</style>
</head>
<body>
<div class="deck">
<div class="slide s1 active" data-note="Opening"><h1>One</h1><p>First body</p><div id="card1" class="card"></div></div>
<div class="slide s2"><h1>Two</h1><p>Second body</p></div>
<div class="slide s3"><h1 id="three">Three</h1><p id="third">Third body NeedleThree</p></div>
<div class="slide s4"><h1>Four</h1><p>Fourth body</p></div>
</div>
<script>
const slides = [...document.querySelectorAll('.slide')]
let at = Math.max(0, slides.findIndex((s) => s.classList.contains('active')))
const show = (i) => {
  at = Math.max(0, Math.min(slides.length - 1, i))
  slides.forEach((s, n) => s.classList.toggle('active', n === at))
}
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const t = e.target
  if (t && t.closest && t.closest('input, textarea, select, [contenteditable]')) return
  const key = e.key
  if (key === 'ArrowRight' || key === 'ArrowDown' || key === 'PageDown' || key === ' ') {
    e.preventDefault()
    show(at + 1)
  } else if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp') {
    e.preventDefault()
    show(at - 1)
  } else if (key === 'Home') {
    e.preventDefault()
    show(0)
  } else if (key === 'End') {
    e.preventDefault()
    show(slides.length - 1)
  } else if (key === 'n' || key === 'N') {
    document.body.classList.toggle('notes-open')
  } else if (key === 'g' || key === 'G') {
    document.body.classList.toggle('overview')
  } else if (key === 'f' || key === 'F') {
    document.body.classList.toggle('fullscreen')
  }
})
</script>
</body>
</html>
`

async function openDeck(name: string) {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-html-'))
  const htmlPath = join(dir, 'deck.html')
  await writeFile(htmlPath, SOURCE)
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: name,
    openFile: htmlPath,
  })
  const editorPage = await waitForPageWithUrl(launched.app, '://html/')
  await expect(editorPage.locator('.ribbon-body')).toBeVisible()
  const frame = editorPage.frameLocator('.preview-frame')
  await expect(frame.locator('.slide.active h1')).toHaveText('One')
  // wait for the deck report to settle into the fixed-canvas preview before measuring anything
  await expect(editorPage.locator('.preview-stage')).toHaveAttribute('data-canvas', 'deck')
  return { launched, editorPage, frame, htmlPath }
}

test.describe('html editor: slide editing', () => {
  test('rail arrow keys move between slides and keep focus on the current thumbnail', async () => {
    const name = 'html-slide-edit-rail-keys'
    const { launched, editorPage, frame } = await openDeck(name)
    try {
      const rail = editorPage.getByRole('navigation', { name: 'Slides' })
      const thumbs = rail.locator('.page-thumb')
      const current = rail.locator('.page-thumb[aria-current="page"]')
      const shown = frame.locator('.slide.active h1')
      await expect(thumbs).toHaveCount(4)

      await rail.getByRole('button', { name: 'Go to slide 1' }).click()
      await expect(thumbs.nth(0)).toBeFocused()

      const steps: Array<[string, number, string]> = [
        ['ArrowRight', 1, 'Two'],
        ['ArrowLeft', 0, 'One'],
        ['ArrowDown', 1, 'Two'],
        ['ArrowDown', 2, 'Three'],
        ['ArrowUp', 1, 'Two'],
        ['PageDown', 2, 'Three'],
        ['PageUp', 1, 'Two'],
        ['End', 3, 'Four'],
        ['Home', 0, 'One'],
      ]
      for (const [key, index, title] of steps) {
        await editorPage.keyboard.press(key)
        await expect(current).toHaveCount(1)
        await expect(thumbs.nth(index)).toHaveAttribute('aria-current', 'page')
        await expect(thumbs.nth(index)).toBeFocused()
        await expect(shown).toHaveText(title)
      }
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })

  test('going to another slide clears the selection', async () => {
    const name = 'html-slide-edit-clear-selection'
    const { launched, editorPage, frame } = await openDeck(name)
    try {
      const rail = editorPage.getByRole('navigation', { name: 'Slides' })
      const shown = frame.locator('.slide.active h1')
      await editorPage.locator('.ribbon').getByRole('tab', { name: /Split/ }).click()
      await expect(editorPage.locator('.workspace')).toHaveClass(/view-split/)

      await clickInFrame(editorPage, frame.locator('#card1'), { x: 300, y: 120 })
      await expect(editorPage.locator('.crumb.current')).toHaveText('div#card1.card')
      await expect(editorPage.locator('.hx-float')).toBeVisible()
      await expect(frame.locator('[data-gx-inspector-label]')).toHaveText('div#card1.card')

      await rail.getByRole('button', { name: 'Go to slide 2' }).click()
      await expect(shown).toHaveText('Two')
      await expect(editorPage.locator('.crumb.current')).toHaveCount(0)
      await expect(editorPage.locator('.hx-float')).toHaveCount(0)
      await expect(frame.locator('[data-gx-inspector-label]')).toBeHidden()
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })

  test('dragging the right resize handle 10 screen px grows the card by 10 screen px', async () => {
    const name = 'html-slide-edit-resize'
    const { launched, editorPage, frame } = await openDeck(name)
    try {
      const content = editorPage.locator('.source-editor .cm-content')
      await editorPage.locator('.ribbon').getByRole('tab', { name: /Split/ }).click()
      await expect(editorPage.locator('.workspace')).toHaveClass(/view-split/)

      const card = frame.locator('#card1')
      await clickInFrame(editorPage, card, { x: 300, y: 120 })
      await expect(editorPage.locator('.crumb.current')).toHaveText('div#card1.card')
      const handle = frame.locator('[data-gx-inspector-handle="e"]')
      await expect(handle).toBeVisible()

      const before = await frameBox(editorPage, card)
      const grip = await framePoint(editorPage, handle)
      await editorPage.mouse.move(grip.x, grip.y)
      await editorPage.mouse.down()
      await editorPage.mouse.move(grip.x + 10, grip.y, { steps: 5 })
      await editorPage.mouse.up()

      await expect(content).toContainText(/<div id="card1" class="card" style="width: \d+px">/)
      const written = Number(/style="width: (\d+)px"/.exec(await content.innerText())![1])
      const expected = Math.round(400 + 10 / before.scale)
      expect(Math.abs(written - expected)).toBeLessThanOrEqual(2)

      const after = await frameBox(editorPage, card)
      const grew = after.box.width * after.scale - before.box.width * before.scale
      expect(Math.abs(grew - 10)).toBeLessThanOrEqual(2)
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })

  test('200% zoom draws the title twice as big without changing the deck layout', async () => {
    const name = 'html-slide-edit-zoom'
    const { launched, editorPage, frame } = await openDeck(name)
    try {
      const shown = frame.locator('.slide.active h1')
      await expect(shown).toHaveText('One')
      const before = await frameBox(editorPage, shown)

      const zoomIn = editorPage.getByRole('button', { name: 'Zoom in' })
      for (let i = 0; i < 10; i++) await zoomIn.click()
      await expect(editorPage.locator('.zoom-value')).toHaveText('200%')
      await expect
        .poll(async () => (await frameBox(editorPage, shown)).frame.width)
        .toBeGreaterThan(before.frame.width * 1.8)

      const after = await frameBox(editorPage, shown)
      // the deck still lays out at 1920x1080: only the host's drawing of it grew. Zooming in can
      // add stage scrollbars, which shifts the fit-to-stage basis slightly, so allow 0.1.
      expect(Math.abs(after.box.width - before.box.width)).toBeLessThanOrEqual(1)
      expect(Math.abs(after.frame.width / before.frame.width - 2)).toBeLessThan(0.1)
      const screenRatio = (after.box.width * after.scale) / (before.box.width * before.scale)
      expect(Math.abs(screenRatio - 2)).toBeLessThan(0.1)
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })

  test('after zooming in, Space-drag scrolls the stage while the slide stays put', async () => {
    const name = 'html-slide-edit-pan'
    const { launched, editorPage, frame } = await openDeck(name)
    try {
      const stage = editorPage.locator('.preview-stage')
      const shown = frame.locator('.slide.active h1')
      await expect(shown).toHaveText('One')
      const zoomIn = editorPage.getByRole('button', { name: 'Zoom in' })
      for (let i = 0; i < 10; i++) await zoomIn.click()
      await expect(editorPage.locator('.zoom-value')).toHaveText('200%')
      // wait until the zoomed deck overflows the stage sideways, so a pan has room to scroll
      await expect
        .poll(() => stage.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeGreaterThan(0)
      const frameRect = await frameBox(editorPage, shown)
      const titleBefore = await shown.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, top: r.top, width: r.width, height: r.height }
      })

      // put focus in the frame and leave nothing selected
      const stageBox = (await stage.boundingBox())!
      const cx = stageBox.x + stageBox.width / 2
      const cy = stageBox.y + stageBox.height / 2
      await editorPage.mouse.click(cx, cy)
      // the click selects the slide: wait for that and for the frame to hold keyboard focus
      await expect(editorPage.locator('.hx-float')).toBeVisible()
      await expect.poll(() => frame.locator('body').evaluate(() => document.hasFocus())).toBe(true)
      await editorPage.keyboard.press('Escape')
      await editorPage.keyboard.press('Escape')
      await expect(editorPage.locator('.hx-float')).toHaveCount(0)

      const scrollBefore = await stage.evaluate((el) => ({
        left: el.scrollLeft,
        top: el.scrollTop,
      }))
      await editorPage.keyboard.down('Space')
      await editorPage.waitForTimeout(80)
      await editorPage.mouse.move(cx, cy)
      await editorPage.mouse.down()
      // in one move: for a frame of its own process DevTools input makes up screenX/screenY from
      // where that frame was last known to be, so once the stage scrolls under the pointer the
      // next moves are off by the scroll. A real mouse reports its own screen position.
      await editorPage.mouse.move(cx - 120, cy - 60)
      await expect(stage).toHaveAttribute('data-pan', 'active')
      await editorPage.mouse.up()
      await editorPage.keyboard.up('Space')
      await expect.poll(async () => stage.evaluate((el) => el.getAttribute('data-pan'))).toBeNull()

      const scrollAfter = await stage.evaluate((el) => ({
        left: el.scrollLeft,
        top: el.scrollTop,
      }))
      expect(Math.abs(scrollAfter.left - scrollBefore.left - 120)).toBeLessThanOrEqual(6)
      expect(Math.abs(scrollAfter.top - scrollBefore.top - 60)).toBeLessThanOrEqual(6)

      // the slide did not move inside its frame and is still the one on show
      await expect(shown).toHaveText('One')
      await expect(frame.locator('.slide.active')).toHaveCount(1)
      const titleAfter = await shown.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, top: r.top, width: r.width, height: r.height }
      })
      expect(titleAfter).toEqual(titleBefore)
      const frameAfter = await frameBox(editorPage, shown)
      expect(frameAfter.innerWidth).toBe(frameRect.innerWidth)
      expect(frameAfter.innerHeight).toBe(frameRect.innerHeight)
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })

  test('inserting a heading with nothing selected lands inside the visible slide', async () => {
    const name = 'html-slide-edit-insert'
    const { launched, editorPage, frame } = await openDeck(name)
    try {
      const content = editorPage.locator('.source-editor .cm-content')
      await editorPage.locator('.ribbon').getByRole('tab', { name: /Split/ }).click()
      await editorPage
        .getByRole('navigation', { name: 'Slides' })
        .getByRole('button', { name: 'Go to slide 2' })
        .click()
      await expect(frame.locator('.slide.active h1')).toHaveText('Two')

      await editorPage
        .locator('.ribbon')
        .getByRole('button', { name: 'Heading', exact: true })
        .click()
      const fresh = frame.locator('.slide.active h2')
      await expect(fresh).toHaveText('New heading')
      await expect(fresh).toHaveAttribute('contenteditable', 'true')
      await expect(frame.locator('.slide h2')).toHaveCount(1)

      const place = await fresh.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const s = el.closest('.slide')!.getBoundingClientRect()
        // the inspector's own chrome (handles, grip, label) may sit over the heading on a
        // small stage, so look past it: no slide content may cover the centre
        const hit = document
          .elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          .find((n) => !n.hasAttribute('data-gx-inspector'))
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          slide: { left: s.left, top: s.top, right: s.right, bottom: s.bottom },
          innerHeight: window.innerHeight,
          hit: !!hit && hit.closest('h2') === el,
          hitWhat: hit ? `${hit.tagName}.${hit.className}` : 'nothing',
        }
      })
      expect(place.left).toBeGreaterThanOrEqual(place.slide.left - 1)
      expect(place.right).toBeLessThanOrEqual(place.slide.right + 1)
      expect(place.top).toBeGreaterThanOrEqual(place.slide.top - 1)
      expect(place.bottom).toBeLessThanOrEqual(place.slide.bottom + 1)
      expect(place.top).toBeGreaterThanOrEqual(0)
      expect(place.bottom).toBeLessThanOrEqual(place.innerHeight + 1)
      expect(place.hit, `centre hits ${place.hitWhat}`).toBe(true)

      await frame.locator('body').press('Escape')
      await expect(fresh).not.toHaveAttribute('contenteditable', 'true')
      await expect(content).toContainText(
        /<div class="slide s2">[\s\S]*?<h2 style="font-size: 59px;">New heading<\/h2>[\s\S]*?<\/div>\s*<div class="slide s3">/,
      )
      const source = await content.innerText()
      expect(source.match(/<h2/g)?.length ?? 0).toBe(1)
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })

  test('Enter in edited slide text saves as a real line break', async () => {
    const name = 'html-slide-edit-enter-br'
    const { launched, editorPage, frame } = await openDeck(name)
    try {
      const content = editorPage.locator('.source-editor .cm-content')
      await editorPage.locator('.ribbon').getByRole('tab', { name: /Split/ }).click()
      await expect(editorPage.locator('.workspace')).toHaveClass(/view-split/)

      const para = frame.locator('.slide.active p').first()
      // click the middle of the text run: the resize handles (9 screen px, tens of frame px at
      // this scale) sit on the element's edges and would take the caret hit test at (20, 12)
      const at = await para.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const r = range.getBoundingClientRect()
        const box = el.getBoundingClientRect()
        return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top }
      })
      await clickInFrame(editorPage, para, at)
      await expect(para).toHaveAttribute('contenteditable', 'true')
      await editorPage.keyboard.press('End')
      await editorPage.keyboard.press('Enter')
      await editorPage.keyboard.type('Next line')
      expect(await para.evaluate((el) => el.querySelectorAll('br').length)).toBe(1)
      expect(await para.evaluate((el) => el.children.length)).toBe(1)
      await frame.locator('body').press('Escape')
      await expect(para).not.toHaveAttribute('contenteditable', 'true')

      await expect(content).toContainText(/<p>First body<br>Next line<\/p>/)
      const source = await content.innerText()
      expect(source.match(/<br/g)?.length ?? 0).toBe(1)
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })

  test('find jumps to the slide that holds the match and closing it restores the view', async () => {
    const name = 'html-slide-edit-find'
    const { launched, editorPage, frame } = await openDeck(name)
    try {
      const rail = editorPage.getByRole('navigation', { name: 'Slides' })
      const thumbs = rail.locator('.page-thumb')
      await expect(editorPage.locator('.workspace')).toHaveClass(/view-preview/)
      await expect(editorPage.locator('.pane-source')).toBeHidden()
      await rail.getByRole('button', { name: 'Go to slide 1' }).click()

      await editorPage.keyboard.press('ControlOrMeta+f')
      const panel = editorPage.locator('.find-panel')
      await expect(panel).toBeVisible()
      await expect(editorPage.locator('.workspace')).toHaveClass(/view-split/)
      const query = panel.locator('.find-input').first()
      await expect(query).toBeFocused()
      await query.fill('NeedleThree')
      await expect(panel.locator('.find-count')).toHaveText('1/1')

      await editorPage.keyboard.press('Enter')
      await expect(frame.locator('.slide.active h1')).toHaveText('Three')
      await expect(thumbs.nth(2)).toHaveAttribute('aria-current', 'page')
      await expect(editorPage.locator('.crumb.current')).toHaveText('p#third')

      await editorPage.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      await expect(editorPage.locator('.workspace')).toHaveClass(/view-preview/)
      await expect(editorPage.locator('.pane-source')).toBeHidden()
      await expect(frame.locator('.slide.active h1')).toHaveText('Three')
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })

  test('arrow keys turn slides right after F5 starts the presentation', async () => {
    const name = 'html-slide-edit-f5-keys'
    const { launched, editorPage, frame } = await openDeck(name)
    try {
      const shown = frame.locator('.slide.active h1')
      await expect(shown).toHaveText('One')

      await editorPage.keyboard.press('F5')
      await expect(editorPage.locator('.app')).toHaveClass(/present/)
      await expect(editorPage.locator('.ribbon-body')).toBeHidden()
      // the show hands keyboard focus to the presented frame, and the frame's document takes it
      await expect
        .poll(() =>
          editorPage.evaluate(() => document.activeElement?.matches('iframe.preview-frame')),
        )
        .toBe(true)
      await expect.poll(() => frame.locator('body').evaluate(() => document.hasFocus())).toBe(true)

      await editorPage.keyboard.press('ArrowRight')
      await expect(shown).toHaveText('Two')
      await editorPage.keyboard.press('ArrowRight')
      await expect(shown).toHaveText('Three')
      await editorPage.keyboard.press('ArrowLeft')
      await expect(shown).toHaveText('Two')

      await editorPage.keyboard.press('Escape')
      await expect(editorPage.locator('.app')).not.toHaveClass(/present/)
      await expect(editorPage.locator('.ribbon-body')).toBeVisible()
      await expect(shown).toHaveText('Two')
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })

  test('duplicate, delete and move keep one active slide and undo restores the file', async () => {
    const name = 'html-slide-edit-manage'
    const { launched, editorPage, frame, htmlPath } = await openDeck(name)
    try {
      const rail = editorPage.getByRole('navigation', { name: 'Slides' })
      const thumbs = rail.locator('.page-thumb')
      const current = rail.locator('.page-thumb[aria-current="page"]')
      const shown = frame.locator('.slide.active h1')
      const active = frame.locator('.slide.active')
      const undo = editorPage.locator('.ribbon').getByRole('button', { name: 'Undo', exact: true })
      await editorPage.locator('.ribbon').getByRole('tab', { name: /Split/ }).click()
      await expect(editorPage.locator('.workspace')).toHaveClass(/view-split/)

      const settled = async () => {
        await expect(thumbs.nth(0)).toHaveAttribute('draggable', 'true')
      }
      const expectOrder = async (titles: string[]) => {
        await expect(thumbs).toHaveCount(titles.length)
        for (let i = 0; i < titles.length; i++) {
          const title = thumbs
            .nth(i)
            .locator('.slide-thumb-frame-shown')
            .contentFrame()
            .locator('.slide.active h1')
          await expect(title).toHaveText(titles[i])
        }
      }

      await expectOrder(['One', 'Two', 'Three', 'Four'])
      await settled()
      await rail.getByRole('button', { name: 'Go to slide 1' }).click()
      await expect(thumbs.nth(0)).toBeFocused()

      // duplicate the first slide: the copy becomes current and only it is active
      await editorPage.keyboard.press('ControlOrMeta+d')
      await expect(thumbs).toHaveCount(5)
      await expectOrder(['One', 'One', 'Two', 'Three', 'Four'])
      await expect(current).toHaveCount(1)
      await expect(thumbs.nth(1)).toHaveAttribute('aria-current', 'page')
      await expect(thumbs.nth(1)).toBeFocused()
      await expect(active).toHaveCount(1)
      await expect(shown).toHaveText('One')
      await settled()
      await editorPage.waitForTimeout(700)

      // step to the next slide and delete it
      await editorPage.keyboard.press('ArrowDown')
      await expect(current).toHaveCount(1)
      await expect(thumbs.nth(2)).toHaveAttribute('aria-current', 'page')
      await expect(thumbs.nth(2)).toBeFocused()
      await expect(active).toHaveCount(1)
      await expect(shown).toHaveText('Two')

      await editorPage.keyboard.press('Delete')
      await expect(thumbs).toHaveCount(4)
      await expectOrder(['One', 'One', 'Three', 'Four'])
      await expect(current).toHaveCount(1)
      await expect(thumbs.nth(2)).toHaveAttribute('aria-current', 'page')
      await expect(active).toHaveCount(1)
      await expect(shown).toHaveText('Three')
      await settled()
      await editorPage.waitForTimeout(700)

      // the removed thumbnail took focus with it: pick the current one, then move it up
      await rail.getByRole('button', { name: 'Go to slide 3' }).click()
      await expect(thumbs.nth(2)).toBeFocused()
      await editorPage.keyboard.press('ControlOrMeta+Shift+ArrowUp')
      await expect(thumbs).toHaveCount(4)
      await expectOrder(['One', 'Three', 'One', 'Four'])
      await expect(current).toHaveCount(1)
      await expect(thumbs.nth(1)).toHaveAttribute('aria-current', 'page')
      await expect(active).toHaveCount(1)
      await expect(shown).toHaveText('Three')
      await settled()
      await editorPage.waitForTimeout(700)

      // three undo steps put the source back exactly as it was
      await undo.click()
      await settled()
      await expectOrder(['One', 'One', 'Three', 'Four'])
      await expect(current).toHaveCount(1)
      await expect(active).toHaveCount(1)

      await undo.click()
      await settled()
      await expectOrder(['One', 'One', 'Two', 'Three', 'Four'])
      await expect(current).toHaveCount(1)
      await expect(active).toHaveCount(1)

      await undo.click()
      await settled()
      await expectOrder(['One', 'Two', 'Three', 'Four'])
      await expect(current).toHaveCount(1)
      await expect(active).toHaveCount(1)
      await expect(undo).toBeDisabled()

      await editorPage.keyboard.press('ControlOrMeta+s')
      await expect(editorPage.locator('.status-save')).toHaveText(/Saved/)
      expect(await readFile(htmlPath, 'utf8')).toBe(SOURCE)
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })

  test('editing speaker notes writes data-note back to the slide source', async () => {
    const name = 'html-slide-edit-notes'
    const { launched, editorPage, frame } = await openDeck(name)
    try {
      const content = editorPage.locator('.source-editor .cm-content')
      const rail = editorPage.getByRole('navigation', { name: 'Slides' })
      const notes = editorPage.getByRole('region', { name: 'Speaker notes' })
      const input = editorPage.getByRole('textbox', { name: 'Speaker notes' })
      const number = notes.locator('.hx-notes-number')
      await editorPage.locator('.ribbon').getByRole('tab', { name: /Split/ }).click()
      await expect(editorPage.locator('.workspace')).toHaveClass(/view-split/)

      await expect(notes).toBeVisible()
      await expect(number).toHaveText('Slide 1')
      await expect(input).toBeEnabled()
      await expect(input).toHaveValue('Opening')

      // Ctrl/Cmd+Enter commits the note for the first slide
      await input.click()
      await editorPage.keyboard.press('ControlOrMeta+End')
      await editorPage.keyboard.type(' cue')
      await editorPage.keyboard.press('ControlOrMeta+Enter')
      await expect(content).toContainText('data-note="Opening cue"')

      // the second slide has no note yet: its box starts empty and typing alone does not write
      await rail.getByRole('button', { name: 'Go to slide 2' }).click()
      await expect(frame.locator('.slide.active h1')).toHaveText('Two')
      await expect(number).toHaveText('Slide 2')
      await expect(input).toBeEnabled()
      await expect(input).toHaveValue('')
      await input.click()
      await editorPage.keyboard.type('Second cue')
      expect(await content.innerText()).not.toContain('Second cue')

      // leaving the slide commits its note to that slide's tag
      await rail.getByRole('button', { name: 'Go to slide 3' }).click()
      await expect(frame.locator('.slide.active h1')).toHaveText('Three')
      await expect(number).toHaveText('Slide 3')
      await expect(input).toBeEnabled()
      await expect(input).toHaveValue('')
      await expect(content).toContainText(
        '<div class="slide s2" data-note="Second cue"><h1>Two</h1>',
      )

      // coming back shows the saved note, and the deck keeps its data-note convention
      await rail.getByRole('button', { name: 'Go to slide 2' }).click()
      await expect(number).toHaveText('Slide 2')
      await expect(input).toHaveValue('Second cue')
      const source = await content.innerText()
      expect(source).toContain('data-note="Opening cue"')
      expect(source).not.toContain('data-notes=')
    } finally {
      await closeAndSaveVideo(launched, name)
    }
  })
})
