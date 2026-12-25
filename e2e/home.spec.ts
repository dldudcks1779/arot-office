import { test, expect } from '@playwright/test'
import { launchShell, closeAndSaveVideo, screenshotPath, waitForPageWithUrl } from './helpers'

test.describe('home screen', () => {
  test('shows hero, quick-create cards and tab bar', async () => {
    const launched = await launchShell({ onboardingSeen: true, videoDir: 'home-basics' })
    const { page } = launched
    try {
      await expect(page.locator('.home-hero')).toBeVisible()
      // one compact tile per new-document kind; Open file and PDF tools sit under them
      await expect(page.locator('.quick-card')).toHaveCount(11)
      // picked by kind, not by position: adding an editor to Settings → General must not break this
      const card = (kind: string) => page.locator(`.quick-card[data-kind="${kind}"]`)
      // the names carry no "AI": every editor has it
      await expect(card('docx')).toHaveText('Docs')
      await expect(card('xlsx')).toHaveText('Sheets')
      await expect(card('pptx')).toHaveText('Slides')
      await expect(card('md')).toHaveText('Markdown')
      await expect(card('html')).toHaveText('HTML')
      await expect(card('xmind')).toHaveText('Mind Map')
      await expect(card('drawio')).toHaveText('Diagram')
      await expect(card('whiteboard')).toHaveText('Whiteboard')
      // not in an installed app until voice notes are released (apps/voice/release.json)
      await expect(card('voice')).toHaveText('Voice note')
      await expect(card('hwp')).toHaveText('HWP')
      await expect(card('pdf')).toHaveText('PDF')
      await expect(page.locator('.quick-card .ai-chip')).toHaveCount(0)
      // the one filled button, and PDF tools as a text button beside it
      await expect(page.locator('.quick-actions .quick-open')).toHaveText('Open file')
      await expect(page.locator('.quick-actions [data-kind="pdfTools"]')).toContainText('PDF tools')
      // the agent is not a document to make: it sits in the sidebar, under Ask AI
      // and the project folders (decision 0088)
      const nav = page.locator('.sidebar-nav .nav-label')
      await expect(nav).toHaveText(['Recent', 'Starred', 'Ask AI', 'Projects', 'Agent'])
      await expect(page.locator('.sidebar-nav .nav-item').nth(4)).toHaveAttribute(
        'title',
        'Work in a folder with Claude Code or Codex',
      )
      await expect(page.locator('.tab-bar .tab-item.tab-home')).toBeVisible()
      await page.screenshot({ path: screenshotPath('home-overview') })
      // clicking it opens the agent window
      await page.locator('.sidebar-nav .nav-item').nth(4).click()
      const agent = await waitForPageWithUrl(launched.app, 'agent.html', 30_000)
      await expect(agent.locator('.agent')).toBeVisible()
    } finally {
      await closeAndSaveVideo(launched, 'home-basics')
    }
  })

  test('renders localized UI when GENOFFICE_LANG=zh-CN', async () => {
    const launched = await launchShell({
      onboardingSeen: true,
      lang: 'zh-CN',
      videoDir: 'home-zh-cn',
    })
    const { page } = launched
    try {
      await expect(page.locator('.nav-item .nav-label').first()).toHaveText('最近')
      await page.screenshot({ path: screenshotPath('home-zh-cn') })
    } finally {
      await closeAndSaveVideo(launched, 'home-zh-cn')
    }
  })
})
