import { expect, test, type Page } from '@playwright/test';

async function dismissOnboarding(page: Page): Promise<void> {
  const card = page.getByTestId('onboarding-card');
  if (await card.isVisible().catch(() => false)) {
    await card.getByRole('button', { name: '开始探索' }).click().catch(async () => {
      await card.getByRole('button', { name: '关闭' }).click().catch(() => undefined);
    });
  }
  await expect(page.getByTestId('workbench-header')).toBeVisible({ timeout: 60000 });
}

test('workbench loads with 3D viewport, zero page errors and Full Pro Mode opens panels', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('workbench-root')).toBeVisible({ timeout: 60000 });
  await dismissOnboarding(page);
  await expect(page.getByTestId('world-stage')).toBeVisible();
  await expect(page.getByTestId('world-viewport')).toBeVisible();
  await expect(page.getByTestId('zone-badge')).toBeVisible();

  // Default minimalist mode: base editor is not open yet.
  await expect(page.getByTestId('panel-baseEditor')).toHaveCount(0);

  const layoutMetrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    topbarHeight: document.querySelector('[data-testid="workbench-header"]')?.getBoundingClientRect().height ?? 0
  }));
  expect(layoutMetrics.scrollWidth).toBeLessThanOrEqual(layoutMetrics.innerWidth + 1);
  expect(layoutMetrics.topbarHeight).toBeLessThanOrEqual(54);

  const proBtn = page.getByTestId('professional-mode-button');
  await expect(proBtn).toHaveText(/专业全展开/);
  await proBtn.click();
  await expect(proBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('panel-baseEditor')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('panel-geneWorkshop')).toBeVisible();
  await expect(page.getByTestId('panel-brain')).toBeVisible();

  // Return to minimalist mode so next assertions stay focused.
  await proBtn.click();
  await expect(proBtn).toHaveAttribute('aria-pressed', 'false');
  expect(pageErrors).toEqual([]);
});

test('base edit, gacha draw, manual branch save and BIOR1 offline export flow', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('workbench-root')).toBeVisible({ timeout: 60000 });
  await dismissOnboarding(page);

  // Best-effort pause of live simulation ticks while performing precise lab edits.
  // The simulation worker acknowledges pause after its current tick batch completes.
  await page.getByTestId('pause-play-button').click({ timeout: 20000 }).catch(() => undefined);

  // Ensure an organism is selected for target editors.
  const firstRow = page.locator('[data-testid^="organism-row-"]').first();
  await expect(firstRow).toBeVisible({ timeout: 60000 });
  await firstRow.click();

  // Open base editor from stage quick action and edit a real base.
  await page.getByTestId('world-stage').getByRole('button', { name: /碱基编辑/ }).click();
  await expect(page.getByTestId('panel-baseEditor')).toBeVisible();
  const strip = page.getByTestId('codon-strip');
  await expect(strip).toBeVisible();
  const baseButtons = strip.locator('button[data-pos]');
  await expect(baseButtons.first()).toBeVisible();
  await baseButtons.nth(3).click();
  await page.getByTestId('base-pick-T').click();
  const notesBox = page.getByTestId('base-edit-notes');
  await expect(notesBox).toBeVisible();
  await expect.poll(async () => (await notesBox.innerText()).trim().length).toBeGreaterThan(8);
  await expect(notesBox).not.toContainText('正在写入染色体', { timeout: 60000 });

  // Draw one gacha card via modal.
  await page.getByTestId('gacha-ribbon-button').click();
  await expect(page.getByTestId('gacha-modal')).toBeVisible();
  await page.getByTestId('gacha-modal-draw-one').click();
  await expect(page.getByTestId('gacha-reveal-cards')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('[data-testid^="gacha-card-"]').first()).toBeVisible();
  await page.getByTestId('gacha-close-all').click();
  await expect(page.getByTestId('gacha-modal')).toHaveCount(0);

  // Manual save and open branch tree, verify branch nodes appear.
  await page.getByTestId('manual-save-button').click();
  await page.getByTestId('branch-tree-toggle').click();
  await expect(page.getByTestId('branch-tree-panel')).toBeVisible();
  await expect(page.getByTestId('branch-tree-svg')).toBeVisible();
  await expect.poll(() => page.getByTestId('branch-tree-node').count()).toBeGreaterThan(0);

  // Export single organism biocode (no password) and assert BIOR1. prefix.
  await page.getByRole('button', { name: '导入导出' }).click();
  await expect(page.getByTestId('modal-import-export')).toBeVisible();
  await expect(page.getByTestId('biocode-output')).toBeVisible();
  await page.getByTestId('biocode-export-button').click();
  await expect(page.getByTestId('biocode-output')).toHaveValue(/^BIOR1\./, { timeout: 30000 });

  expect(pageErrors).toEqual([]);
});
