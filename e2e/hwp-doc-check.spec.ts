/**
 * The document check over a real government form: the app's plugin reads the document,
 * `@genoffice/doc-rules` judges it, and the panel lists what it found. Nothing here calls
 * a model, so the check must work on a PC with no AI connection at all.
 */
import { test, expect } from '@playwright/test'
import { join } from 'node:path'
import { closeAndSaveVideo, launchShell, screenshotPath, waitForPageWithUrl } from './helpers'

/** A school council form (교과협의록): a table whose cells hold tables. */
const FORM = join(__dirname, '../apps/hwp/tests/fixtures/nested-form.hwp')

test('lists the findings of a form with tables inside tables', async () => {
  const launched = await launchShell({ onboardingSeen: true, videoDir: 'hwp-doc-check' })
  const { page } = launched
  try {
    await page.evaluate((path) => window.aiOffice.openPath(path), FORM)
    const hwp = await waitForPageWithUrl(launched.app, '://hwp/')
    await hwp.waitForSelector('.hwp-app[data-phase="ready"]', { timeout: 90_000 })

    await hwp.getByRole('button', { name: 'Document check', exact: true }).click()
    const panel = hwp.locator('.doc-check')
    await expect(panel).toBeVisible()

    // the nested tables are the one thing the rules can call wrong without a person
    await expect(panel.locator('.doc-check-badge.violation').first()).toContainText('Violation')
    // rule titles stay Korean: the rule set targets Korean documents
    await expect(
      panel.locator('.doc-check-finding-title').filter({ hasText: '표 안의 표' }),
    ).toBeVisible()

    // each finding lists the places it found, and a place moves the caret there
    const places = panel.locator('.doc-check-place')
    await expect(places.first()).toBeVisible()
    await hwp.screenshot({ path: screenshotPath('hwp-doc-check') })
    await places.first().click()
    await expect(panel).toBeVisible()

    // the switch shows the checks that are off by default, without reading the document again
    await panel.locator('.doc-check-extra input').check()
    await expect(panel.locator('.doc-check-finding').first()).toBeVisible()

    // the findings can be handed to the AI: the request waits in the input box, unsent
    await panel.getByRole('button', { name: 'Hand the fixing to the AI', exact: true }).click()
    await expect(hwp.locator('.ai-dock textarea')).toHaveValue(/문서 점검에서 걸린 항목/)
  } finally {
    await closeAndSaveVideo(launched, 'hwp-doc-check')
  }
})

test('says so when a document has nothing to fix', async () => {
  const launched = await launchShell({ onboardingSeen: true, videoDir: 'hwp-doc-check-clean' })
  const { page } = launched
  try {
    await page.locator('.quick-card', { hasText: 'HWP' }).click()
    const hwp = await waitForPageWithUrl(launched.app, '://hwp/')
    await hwp.waitForSelector('.hwp-app[data-phase="ready"]', { timeout: 90_000 })

    await hwp.getByRole('button', { name: 'Document check', exact: true }).click()
    await expect(hwp.locator('.doc-check')).toContainText('Nothing to fix.')
  } finally {
    await closeAndSaveVideo(launched, 'hwp-doc-check-clean')
  }
})

test('switches rule sets, tidies pages, checks placeholders, and cycles AI privacy shield', async () => {
  const launched = await launchShell({ onboardingSeen: true, videoDir: 'hwp-doc-check-upgrade' })
  const { page } = launched
  try {
    await page.evaluate((path) => window.aiOffice.openPath(path), FORM)
    const hwp = await waitForPageWithUrl(launched.app, '://hwp/')
    await hwp.waitForSelector('.hwp-app[data-phase="ready"]', { timeout: 90_000 })

    // Open Document check panel
    await hwp.getByRole('button', { name: 'Document check', exact: true }).click()
    const panel = hwp.locator('.doc-check')
    await expect(panel).toBeVisible()

    // Switch rule set across administration-ko -> readability-ko -> official-style-ko
    const ruleSelect = panel.locator('#doc-check-ruleset')
    await expect(ruleSelect).toHaveValue('administration-ko')
    await ruleSelect.selectOption('readability-ko')
    await expect(ruleSelect).toHaveValue('readability-ko')
    await expect(panel.locator('.doc-check-failed')).toHaveCount(0)
    await ruleSelect.selectOption('official-style-ko')
    await expect(ruleSelect).toHaveValue('official-style-ko')
    await expect(panel.locator('.doc-check-failed')).toHaveCount(0)

    // Run 1-click Pagefit with 'readable' profile, then undo once
    const profileSelect = panel.getByLabel('Page fit & tidy')
    await profileSelect.selectOption('readable')
    await panel.getByRole('button', { name: 'Tidy pages', exact: true }).click()
    await expect(
      panel.locator('.doc-check-note').filter({ hasText: /Tidied|Nothing needed adjustment/ }),
    ).toBeVisible({ timeout: 30_000 })
    await hwp.keyboard.press('Control+z')
    await expect(panel.locator('.doc-check-failed')).toHaveCount(0)

    // The form review now includes the original placeholder scan.
    const form = panel.locator('.form-review')
    await form.getByRole('button', { name: 'Form check', exact: true }).click()
    await expect(form.getByRole('status')).toContainText(/Items to review|Nothing to review/)
    const coverage = form.locator('details[data-group="coverage"]')
    await expect(coverage).toContainText('Body text · Checked')
    await expect(coverage).toContainText('Tables · Checked')

    // Verify AI privacy shield opt-in toggle cycles Off -> Standard -> Strict -> Off
    const aiDock = hwp.locator('.ai-dock')
    if (!(await aiDock.isVisible())) {
      await hwp.getByRole('button', { name: /AI/ }).first().click()
    }
    const privacyBtn = hwp.getByRole('button', { name: /Privacy shield:/ })
    await expect(privacyBtn).toBeVisible()
    await expect(privacyBtn).toContainText('Privacy shield: Off')
    await privacyBtn.click()
    await expect(privacyBtn).toContainText('Privacy shield: Standard')
    await privacyBtn.click()
    await expect(privacyBtn).toContainText('Privacy shield: Strict')
    await privacyBtn.click()
    await expect(privacyBtn).toContainText('Privacy shield: Off')
  } finally {
    await closeAndSaveVideo(launched, 'hwp-doc-check-upgrade')
  }
})
