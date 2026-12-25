import { test, expect } from '@playwright/test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AI_SETTINGS_NOTICE_SEEN, launchShell, closeAndSaveVideo, screenshotPath } from './helpers'

test('Advanced AI settings retain an existing OpenRouter API key and model', async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), 'genoffice-e2e-free-ai-'))
  await writeFile(
    join(userDataDir, 'ai-settings.json'),
    JSON.stringify({
      ...AI_SETTINGS_NOTICE_SEEN,
      provider: 'openrouter',
      providers: {
        openrouter: { apiKey: 'sk-or-v1-seeded', model: 'nvidia/nemotron-3-ultra-550b-a55b:free' },
      },
    }),
  )
  const launched = await launchShell({
    userDataDir,
    onboardingSeen: true,
    videoDir: 'free-ai-settings',
  })
  const { page } = launched
  try {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.locator('.set-nav-item').filter({ hasText: 'AI' }).first().click()
    await expect(page.locator('#set-ai-key')).toHaveCount(0)
    await expect(page.locator('.free-ai-card')).toHaveCount(0)
    await page.locator('.set-adv-toggle').click()
    await expect(page.locator('#set-ai-key')).toHaveValue('sk-or-v1-seeded')
    await expect(page.locator('.set-pane')).toContainText('nvidia/nemotron-3-ultra-550b-a55b:free')
    await page.screenshot({ path: screenshotPath('free-ai-settings') })
  } finally {
    await closeAndSaveVideo(launched, 'free-ai-settings')
  }
})

test('the first-run API key link opens the Advanced model settings', async () => {
  const launched = await launchShell({ videoDir: 'free-ai-onboarding' })
  const { page } = launched
  try {
    const dialog = page.locator('.onb-overlay')
    await expect(dialog).toBeVisible()
    // welcome → pick (everything on) → connect
    await page.locator('.onb-next').click()
    await expect(page.locator('.onb-slide.active')).toHaveAttribute('data-step', 'pick')
    await page.locator('.onb-next').click()
    const step = page.locator('.onb-slide[data-step="connect"]')
    await expect(step.locator('.ai-sub-guide-question')).toHaveText('Which AI do you already use?')
    await expect(step.locator('.free-ai-card')).toHaveCount(0)
    // While the question shows, Solar Free's offer makes the API key way its last
    // answer ("Connect another free AI"); once a path is open (a PC with a
    // subscription jumps straight to it) the link under it does the same.
    await step
      .locator('.ai-sub-guide-path[data-path="free"], [data-action="connect-api-key"]')
      .first()
      .click()
    await expect(page.locator('.set-adv-toggle')).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('#set-ai-key')).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Provider' })).toContainText('Gemini')
    await page.screenshot({ path: screenshotPath('free-ai-onboarding') })
  } finally {
    await closeAndSaveVideo(launched, 'free-ai-onboarding')
  }
})
