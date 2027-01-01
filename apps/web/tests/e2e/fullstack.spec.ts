import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const SELLER_TOKEN = process.env.E2E_SELLER_TOKEN ?? '';
const BUYER_TOKEN = process.env.E2E_BUYER_TOKEN ?? '';
const SHOT_DIR = process.env.E2E_SHOT_DIR ?? '/tmp/bio-screenshots';

interface CloudSnapshotRow {
  id: string;
  localWorldId: string;
  name: string;
  zone: 'normal' | 'special';
  provenance: 'native' | 'imported' | 'sandbox';
  checksum: string;
}

interface MarketListingRow {
  id: string;
  sellerId: string;
  sellerName: string;
  priceEnergy: number;
  status: 'active' | 'sold' | 'cancelled';
  buyerId: string | null;
  blueprint: { id: string; name: string; originZone?: string };
}

function shotPath(name: string): string {
  return `${SHOT_DIR.replace(/\/+$/, '')}/${name}`;
}

async function dismissOnboarding(page: Page): Promise<void> {
  const card = page.getByTestId('onboarding-card');
  if (await card.isVisible().catch(() => false)) {
    await card.getByRole('button', { name: '开始探索' }).click().catch(async () => {
      await card.getByRole('button', { name: '关闭' }).click().catch(() => undefined);
    });
  }
  await expect(page.getByTestId('workbench-header')).toBeVisible({ timeout: 60000 });
  await expect(card).toHaveCount(0, { timeout: 15000 });
}

async function openReadyPage(page: Page, baseURL: string, token?: string): Promise<void> {
  if (token) {
    await page.context().addCookies([
      { name: 'biology_session', value: token, url: baseURL, sameSite: 'Lax' }
    ]);
  }
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('workbench-root')).toBeVisible({ timeout: 60000 });
  await dismissOnboarding(page);
  await expect(page.getByTestId('world-stage')).toBeVisible();
  await expect(page.getByTestId('world-viewport')).toBeVisible();
  await expect(page.getByTestId('zone-badge')).toBeVisible();
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

async function pauseSimIfRunning(page: Page): Promise<void> {
  const btn = page.getByTestId('pause-play-button');
  if ((await btn.getAttribute('title')) === '暂停') {
    await btn.click();
    await expect(btn).toHaveAttribute('title', '继续', { timeout: 20000 });
  }
}

async function expectNoErrorToasts(page: Page): Promise<void> {
  await expect(page.getByTestId('toast-stack').getByRole('alert')).toHaveCount(0);
}

async function apiGet<T>(page: Page, url: string): Promise<T> {
  return page.evaluate(async (u) => {
    const res = await fetch(u, { credentials: 'include' });
    if (!res.ok) throw new Error(`GET ${u} failed with HTTP ${res.status}`);
    return (await res.json()) as T;
  }, url);
}

async function apiSend(
  page: Page,
  method: 'POST',
  url: string,
  body: unknown
): Promise<{ status: number; body: Record<string, unknown> }> {
  return page.evaluate(
    async ({ m, u, payload }) => {
      const res = await fetch(u, {
        method: m,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: res.status, body: json };
    },
    { m: method, u: url, payload: body }
  );
}

async function openToolFromRail(page: Page, groupId: string, panelId: string): Promise<void> {
  await page.getByTestId(`tool-group-${groupId}`).click();
  const flyout = page.getByTestId('tool-rail-flyout');
  await expect(flyout).toBeVisible();
  await flyout.getByTestId(`launch-panel-${panelId}`).click();
  await flyout.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(flyout).toHaveCount(0);
}

async function openRibbonModal(page: Page, label: string, modalTestId: string): Promise<void> {
  await page.getByTestId('action-ribbon').getByRole('button', { name: label, exact: true }).click();
  await expect(page.getByTestId(modalTestId)).toBeVisible();
}

async function closeActiveModal(page: Page, modalTestId: string): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId(modalTestId)).toHaveCount(0, { timeout: 15000 });
}

async function readTopBarOrganismCount(page: Page): Promise<number> {
  const raw = await page.locator('.top-metrics .metric-cell').filter({ hasText: '生物个体' }).locator('.metric-value').innerText();
  return Number(raw.replace(/[^0-9]/g, ''));
}

test.describe('Biology full-stack E2E against production server and PostgreSQL', () => {
  test('guest lab loop: base edit, brain training and synapse tuning, gacha draw, non-blocking manual save and non-destructive branch rollback', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(240000);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await openReadyPage(page, (baseURL || 'http://127.0.0.1:3000').replace(/\/+$/, ''));

    // Screenshot 01: minimalist default first screen at 1440x900 with live 3D deep-sea view.
    await expect(page.getByTestId('professional-mode-button')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('zone-badge')).toContainText('普通演化区');
    await expect(page.locator('[data-testid="world-viewport-canvas-host"] canvas')).toBeVisible({ timeout: 60000 });
    await page.waitForTimeout(3500);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: shotPath('01-first-screen.png') });

    // At least one screenshot at 1920x1080.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(1200);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: shotPath('01-first-screen-1920x1080.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(800);
    await assertNoHorizontalOverflow(page);

    // Select a real organism via roster UI.
    const firstRow = page.locator('[data-testid^="organism-row-"]').first();
    await expect(firstRow).toBeVisible({ timeout: 60000 });
    await firstRow.click();
    await expect(page.locator('.stage-hud-pill')).toContainText('选中个体', { timeout: 20000 });

    // Open base editor from stage quick action and apply a real base substitution.
    await page.getByTestId('world-stage').getByRole('button', { name: /碱基编辑/ }).click();
    const basePanel = page.getByTestId('panel-baseEditor-body');
    await expect(basePanel).toBeVisible({ timeout: 30000 });
    await page.getByTestId('panel-baseEditor').scrollIntoViewIfNeeded();

    const strip = basePanel.getByTestId('codon-strip');
    await expect(strip).toBeVisible();
    const targetBaseBtn = strip.locator('button[data-pos]').nth(3);
    await targetBaseBtn.click();
    const currentBase = (await targetBaseBtn.innerText()).trim().toUpperCase();
    const pickTestId = currentBase === 'T' ? 'base-pick-A' : 'base-pick-T';
    await basePanel.getByTestId(pickTestId).click();

    const notesBox = basePanel.getByTestId('base-edit-notes');
    await expect(notesBox).toBeVisible();
    await expect(notesBox).not.toContainText('正在写入染色体', { timeout: 60000 });
    await expect.poll(async () => (await notesBox.innerText()).trim().length, { timeout: 60000 }).toBeGreaterThan(8);
    expect(await notesBox.innerText()).not.toContain('编辑异常');
    await expectNoErrorToasts(page);

    // Screenshot 02: base editor dock panel in view.
    await page.getByTestId('panel-baseEditor').scrollIntoViewIfNeeded();
    await basePanel.evaluate((el) => {
      const body = el.closest('.panel-body') as HTMLElement | null;
      if (body) body.scrollTop = 120;
    });
    await expect(strip).toBeInViewport();
    await page.screenshot({ path: shotPath('02-base-editor.png') });

    // Open brain panel from ToolRail and run real reward training + synapse fine tuning.
    await openToolFromRail(page, 'neural', 'brain');
    const brainPanel = page.getByTestId('panel-brain-body');
    await expect(brainPanel).toBeVisible({ timeout: 30000 });
    await page.getByTestId('panel-brain').scrollIntoViewIfNeeded();
    await expect(brainPanel.locator('.brain-svg-wrap svg')).toBeVisible();

    const episodesInput = brainPanel.locator('input[type="number"]').first();
    await episodesInput.fill('6');
    await brainPanel.getByRole('button', { name: /正反馈训练/ }).click();
    await expect(brainPanel.locator('.log-box').first()).toContainText('正反馈训练 reward=1.5', { timeout: 60000 });
    await expect(page.getByTestId('toast-stack')).toContainText('已完成 6 轮奖励塑形训练', { timeout: 60000 });
    await expect(brainPanel.getByRole('button', { name: /正反馈训练/ })).toBeEnabled({ timeout: 60000 });
    await expect(brainPanel).toContainText('1.500');

    const weightValue = async (): Promise<number> => {
      const txt = await brainPanel.locator('div.muted.mono').filter({ hasText: /^w1\[0\] = / }).innerText();
      return Number(txt.split('=')[1]?.trim());
    };
    const wBefore = await weightValue();
    await brainPanel.getByRole('button', { name: '应用突触调整' }).click();
    await expect(brainPanel.locator('.log-box').first()).toContainText('tuneSynapse(1, 0, 0.15)', { timeout: 60000 });
    await expect(brainPanel.getByRole('button', { name: '应用突触调整' })).toBeEnabled({ timeout: 60000 });
    await expect.poll(weightValue, { timeout: 30000 }).toBeCloseTo(wBefore + 0.15, 3);
    await expectNoErrorToasts(page);

    // Screenshot 04: maximize brain panel so complete Input/Hidden/Output synaptic graph fits cleanly.
    await page.getByTestId('panel-brain').getByRole('button', { name: '最大化', exact: true }).click();
    const maxHost = page.getByTestId('maximized-panel-host');
    await expect(maxHost).toBeVisible();
    const maxBrain = maxHost.getByTestId('panel-brain-body');
    await expect(maxBrain).toBeVisible();
    await maxBrain.getByRole('button', { name: /正反馈训练/ }).click();
    await expect(maxBrain.locator('.log-box').first()).toContainText('正反馈训练 reward=1.5', { timeout: 60000 });
    const brainSvgBox = await maxBrain.locator('.brain-svg-wrap svg').boundingBox();
    expect(brainSvgBox).not.toBeNull();
    expect((brainSvgBox?.width ?? 0)).toBeGreaterThanOrEqual(480);
    expect((brainSvgBox?.x ?? 0) + (brainSvgBox?.width ?? 0)).toBeLessThanOrEqual(1440);
    await page.screenshot({ path: shotPath('04-brain-panel.png') });
    await maxHost.locator('button', { hasText: '还原面板' }).first().click();
    await expect(maxHost).toHaveCount(0);

    // Gacha draw through modal: revealed card appears with motion enabled, then close.
    await expect(page.getByTestId('workbench-root')).not.toHaveClass(/reduced-motion/);
    await page.getByTestId('gacha-ribbon-button').click();
    const gachaModal = page.getByTestId('gacha-modal');
    await expect(gachaModal).toBeVisible();
    await gachaModal.getByTestId('gacha-modal-draw-one').click();
    await expect(gachaModal.getByTestId('gacha-card-0')).toBeVisible({ timeout: 60000 });
    expect((await gachaModal.getByTestId('gacha-card-0').innerText()).trim().length).toBeGreaterThan(10);
    await page.screenshot({ path: shotPath('03-gacha-ritual.png') });
    await page.getByTestId('gacha-close-all').click();
    await expect(gachaModal).toHaveCount(0);

    // Manual save while measuring main-thread responsiveness (time to next requestAnimationFrame).
    const saveInput = page.getByLabel('存档标签（可选）');
    await saveInput.fill('E2E baseline checkpoint');
    const firstRafDelayMs = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const start = performance.now();
          (document.querySelector('[data-testid="manual-save-button"]') as HTMLButtonElement | null)?.click();
          requestAnimationFrame(() => resolve(performance.now() - start));
        })
    );
    expect(firstRafDelayMs).toBeGreaterThanOrEqual(0);
    expect(firstRafDelayMs).toBeLessThan(3000);
    await expect(page.getByTestId('toast-stack')).toContainText('已保存', { timeout: 30000 });
    await testInfo.attach('manual-save-rAF-delays.json', {
      body: JSON.stringify({ save1NextRafDelayMs: Math.round(firstRafDelayMs) }, null, 2),
      contentType: 'application/json'
    });
    console.log(`[fullstack] manual save 1 next-rAF delay: ${firstRafDelayMs.toFixed(1)} ms`);

    // Second save for richer branch topology.
    await page.getByTestId('manual-save-button').click();
    await expect.poll(async () => page.getByTestId('branch-tree-node').count().catch(() => 0), { timeout: 60000 }).toBeGreaterThanOrEqual(1);

    const branchToggle = page.getByTestId('branch-tree-toggle');
    if ((await branchToggle.getAttribute('aria-pressed')) !== 'true') await branchToggle.click();
    const branchPanel = page.getByTestId('branch-tree-panel');
    await expect(branchPanel).toBeVisible();
    await expect(page.getByTestId('branch-tree-svg')).toBeVisible();
    await expect.poll(() => page.getByTestId('branch-tree-node').count(), { timeout: 60000 }).toBeGreaterThanOrEqual(2);

    const idsBefore = await page.getByTestId('branch-tree-node').evaluateAll((els) => els.map((el) => el.getAttribute('data-branch-id') ?? ''));
    const countBefore = idsBefore.length;

    // Select a historical branch node in SVG and confirm inspector shows that exact branch.
    const targetNode = page.getByTestId('branch-tree-node').nth(0);
    const targetBranchId = (await targetNode.getAttribute('data-branch-id')) ?? '';
    expect(targetBranchId.length).toBeGreaterThan(0);
    await targetNode.locator('circle').click();
    const inspector = branchPanel.getByTestId('branch-detail-inspector');
    await expect(inspector).toBeVisible();
    await expect(inspector).toContainText(targetBranchId.slice(0, 14));

    await branchPanel.getByTestId('branch-rollback-btn').click();
    await expect.poll(() => page.getByTestId('branch-tree-node').count(), { timeout: 90000 }).toBeGreaterThan(countBefore);
    const idsAfter = await page.getByTestId('branch-tree-node').evaluateAll((els) => els.map((el) => el.getAttribute('data-branch-id') ?? ''));
    for (const oldId of idsBefore) {
      expect(idsAfter).toContain(oldId);
    }
    await expect(page.getByTestId('toast-stack')).toContainText('原时间线分支完整保留', { timeout: 30000 });
    await expectNoErrorToasts(page);

    await branchPanel.locator('.branch-canvas-scroll').evaluate((el) => {
      el.scrollLeft = 0;
      el.scrollTop = 0;
    });
    await page.screenshot({ path: shotPath('05-branch-tree.png') });

    // Screenshot 06: gene workshop DSL node graph workshop visible.
    await openToolFromRail(page, 'neural', 'geneWorkshop');
    const gwPanel = page.getByTestId('panel-geneWorkshop');
    await expect(gwPanel).toBeVisible();
    await gwPanel.getByRole('button', { name: '最大化', exact: true }).click();
    await expect(maxHost).toBeVisible();
    const maxGw = maxHost.getByTestId('panel-geneWorkshop-body');
    await expect(maxGw).toBeVisible();
    await expect(maxGw).toContainText('结构有效');
    expect(await maxGw.locator('.dsl-node-box').count()).toBeGreaterThanOrEqual(3);
    await page.screenshot({ path: shotPath('06-gene-workshop.png') });
    await maxHost.locator('button', { hasText: '还原面板' }).first().click();
    await expect(maxHost).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  });

  test('cloud provenance quarantine, normal-zone preservation and public retrieval code resolve', async ({ page, request, baseURL }) => {
    test.setTimeout(240000);
    if (!SELLER_TOKEN || !BUYER_TOKEN) {
      test.skip(true, 'E2E_SELLER_TOKEN and E2E_BUYER_TOKEN are required');
      return;
    }
    const rootUrl = (baseURL || page.url()).replace(/\/+$/, '');
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await openReadyPage(page, rootUrl, SELLER_TOKEN);
    const session = await apiGet<{ user: { username: string } | null; oauthConfigured: boolean }>(page, '/api/auth/session');
    expect(session.user?.username).toBe('E2ESeller');
    await pauseSimIfRunning(page);

    // 1. Native cloud upload via real CloudPanel UI.
    await openRibbonModal(page, '云端账号', 'modal-cloud');
    const cloudModal = page.getByTestId('modal-cloud');
    const cloudBody = cloudModal.getByTestId('panel-cloud-body');
    await expect(cloudBody).toContainText('E2ESeller', { timeout: 30000 });

    const labelInput = cloudBody.getByPlaceholder('云存档备注名称（可选）');
    const uploadBtn = cloudBody.getByTestId('cloud-upload-manual');
    await labelInput.fill('E2E Native Alpha');
    await uploadBtn.click();
    await expect(page.getByTestId('toast-stack')).toContainText('云端存档已上传（目标分区：普通区）', { timeout: 60000 });
    await expect(uploadBtn).toBeEnabled({ timeout: 30000 });
    await labelInput.fill('E2E Native Beta');
    await uploadBtn.click();
    await expect.poll(async () => {
      const data = await apiGet<{ snapshots: CloudSnapshotRow[] }>(page, '/api/cloud/snapshots');
      return data.snapshots.filter((s) => s.zone === 'normal').length;
    }, { timeout: 60000 }).toBeGreaterThanOrEqual(2);

    const afterNative = (await apiGet<{ snapshots: CloudSnapshotRow[] }>(page, '/api/cloud/snapshots')).snapshots;
    const normalBefore = afterNative.filter((s) => s.zone === 'normal');
    expect(normalBefore.length).toBeGreaterThanOrEqual(2);
    await closeActiveModal(page, 'modal-cloud');

    // 2. Export single organism code via UI (BIOR1. unencrypted prefix).
    const firstRow = page.locator('[data-testid^="organism-row-"]').first();
    await expect(firstRow).toBeVisible({ timeout: 60000 });
    await firstRow.click();
    await openRibbonModal(page, '导入导出', 'modal-import-export');
    await expect(page.getByTestId('biocode-output')).toBeVisible();
    await page.getByTestId('biocode-export-button').click();
    await expect(page.getByTestId('biocode-output')).toHaveValue(/^BIOR1\./, { timeout: 60000 });
    const organismCode = await page.getByTestId('biocode-output').inputValue();
    expect(organismCode.startsWith('BIOE1.')).toBe(false);
    await closeActiveModal(page, 'modal-import-export');

    // 3. Create a brand-new fresh world through NewWorldModal UI.
    await page.getByTestId('new-world-button').click();
    const newWorldModal = page.getByTestId('new-world-modal');
    await expect(newWorldModal).toBeVisible();
    await newWorldModal.getByTestId('new-world-name-input').fill('E2E Quarantine World');
    await newWorldModal.getByTestId('new-world-zone-normal').check();
    await newWorldModal.getByTestId('new-world-submit').click();
    await expect(newWorldModal).toHaveCount(0, { timeout: 90000 });
    await expect(page.locator('.world-name')).toHaveText('E2E Quarantine World', { timeout: 90000 });
    await expect(page.locator('[data-testid^="organism-row-"]').first()).toBeVisible({ timeout: 60000 });
    await pauseSimIfRunning(page);
    await expect(page.getByTestId('zone-badge')).toContainText('普通演化区');

    const orgCountBeforeImport = await readTopBarOrganismCount(page);
    expect(orgCountBeforeImport).toBeGreaterThan(0);

    // 4. Import exported code through BiocodePanel UI using non-destructive spawn-new mode.
    await openRibbonModal(page, '导入导出', 'modal-import-export');
    await page.getByTestId('biocode-tab-import').click();
    await page.getByTestId('biocode-import-input').fill(organismCode);
    await page.getByTestId('biocode-preview-button').click();
    const previewBox = page.getByTestId('biocode-preview-box');
    await expect(previewBox).toBeVisible({ timeout: 60000 });

    const spawnRadio = previewBox.locator('label').filter({ hasText: 'spawn-new' }).locator('input[type="radio"]');
    if (!(await spawnRadio.isChecked()) && !(await spawnRadio.isDisabled())) {
      await spawnRadio.check();
    }
    await expect(spawnRadio).toBeChecked();
    await page.getByTestId('biocode-confirm-import').click();
    await expect(previewBox).toHaveCount(0, { timeout: 90000 });
    await expect.poll(() => readTopBarOrganismCount(page), { timeout: 60000 }).toBe(orgCountBeforeImport + 1);
    await expect(page.getByTestId('workbench-header')).toContainText('含外部导入', { timeout: 30000 });
    await expectNoErrorToasts(page);
    await closeActiveModal(page, 'modal-import-export');

    // Ensure an organism is selected for retrieval code packaging.
    await page.locator('[data-testid^="organism-row-"]').first().click();
    await expect(page.locator('.stage-hud-pill')).toContainText('选中个体', { timeout: 20000 });

    // 5. Upload imported world -> server quarantines to special zone with imported provenance.
    await openRibbonModal(page, '云端账号', 'modal-cloud');
    await cloudModal.locator('.modal-body').evaluate((el) => {
      el.scrollTop = 0;
    });
    await cloudBody.getByPlaceholder('云存档备注名称（可选）').fill('E2E External Import World');
    await cloudBody.getByTestId('cloud-upload-manual').click();
    await expect(page.getByTestId('toast-stack')).toContainText('云端已隔离存储', { timeout: 60000 });
    await expect(page.getByTestId('zone-badge')).toContainText('特殊魔改区', { timeout: 30000 });

    await page.screenshot({ path: shotPath('cloud-special-quarantine.png') });

    await expect.poll(async () => {
      const data = await apiGet<{ snapshots: CloudSnapshotRow[] }>(page, '/api/cloud/snapshots');
      return data.snapshots.some((s) => s.zone === 'special' && s.provenance === 'imported');
    }, { timeout: 60000 }).toBe(true);

    const finalSnapshots = (await apiGet<{ snapshots: CloudSnapshotRow[] }>(page, '/api/cloud/snapshots')).snapshots;
    for (const prev of normalBefore) {
      const current = finalSnapshots.find((s) => s.id === prev.id);
      expect(current, `normal snapshot ${prev.id} should still exist`).toBeTruthy();
      expect(current?.zone).toBe('normal');
      expect(current?.checksum).toBe(prev.checksum);
    }

    await cloudModal.locator('.modal-body').evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(cloudBody).toContainText('特殊区');
    await expect(cloudBody).toContainText('普通区');
    await page.screenshot({ path: shotPath('07-cloud-quarantine.png') });

    // 6. Public retrieval code created via UI resolves for unauthenticated caller.
    expect(await cloudBody.locator('select[aria-label="Visibility"]').inputValue()).toBe('public');
    const createCodeBtn = cloudBody.getByTestId('create-retrieval-code-btn');
    await createCodeBtn.scrollIntoViewIfNeeded();
    await expect(createCodeBtn).toBeEnabled({ timeout: 30000 });
    await createCodeBtn.click();

    const rcBox = cloudBody.getByTestId('new-retrieval-code-box');
    await expect(rcBox).toBeVisible({ timeout: 60000 });
    const rcText = await rcBox.locator('textarea').inputValue();
    const rcMatch = rcText.match(/RC1[A-Z2-9]{28}/);
    expect(rcMatch).not.toBeNull();
    const retrievalCode = rcMatch![0]!;

    const resolveRes = await request.post(`${rootUrl}/api/retrieval-codes/resolve`, {
      data: { code: retrievalCode },
      headers: { Origin: rootUrl }
    });
    expect(resolveRes.status()).toBe(200);
    const resolveBody = (await resolveRes.json()) as { encodedData?: string; record?: { visibility?: string } };
    expect(typeof resolveBody.encodedData).toBe('string');
    expect((resolveBody.encodedData ?? '').length).toBeGreaterThan(20);

    await closeActiveModal(page, 'modal-cloud');
    await expectNoErrorToasts(page);
    expect(pageErrors).toEqual([]);
  });

  test('market stipend, seller publish, buyer purchase ledger settlement, normal leaderboard and special-zone rejections', async ({ browser, baseURL }) => {
    test.setTimeout(300000);
    if (!SELLER_TOKEN || !BUYER_TOKEN) {
      test.skip(true, 'E2E_SELLER_TOKEN and E2E_BUYER_TOKEN are required');
      return;
    }
    const rootUrl = (baseURL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
    const sellerCtx: BrowserContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const buyerCtx: BrowserContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const sellerErrors: string[] = [];
    const buyerErrors: string[] = [];

    try {
      const sellerPage = await sellerCtx.newPage();
      const buyerPage = await buyerCtx.newPage();
      sellerPage.on('pageerror', (err) => sellerErrors.push(err.message));
      buyerPage.on('pageerror', (err) => buyerErrors.push(err.message));

      // Seller session + normal native world + stipend.
      await openReadyPage(sellerPage, rootUrl, SELLER_TOKEN);
      await pauseSimIfRunning(sellerPage);
      const sellerSession = await apiGet<{ user: { username: string } | null }>(sellerPage, '/api/auth/session');
      expect(sellerSession.user?.username).toBe('E2ESeller');
      await expect(sellerPage.getByTestId('zone-badge')).toContainText('普通演化区');

      await openRibbonModal(sellerPage, '市场', 'modal-market');
      const sellerMarket = sellerPage.getByTestId('modal-market').getByTestId('panel-market-body');
      await expect(sellerMarket).toContainText('E2ESeller', { timeout: 30000 });
      await sellerMarket.getByTestId('market-claim-stipend').click();
      await expect(sellerPage.getByTestId('toast-stack')).toContainText(/已领取市场虚拟补贴|今日补贴已领取过/, { timeout: 30000 });

      const sellerLedgerBefore = (await apiGet<{ balance: number }>(sellerPage, '/api/market/ledger')).balance;
      const beforePubListings = (await apiGet<{ listings: MarketListingRow[] }>(sellerPage, '/api/market/listings?status=all')).listings;
      const idsBeforePub = new Set(beforePubListings.map((l) => l.id));

      // Publish first unlocked normal blueprint at price 150.
      const bpSelect = sellerMarket.locator('select[aria-label="上架蓝图"]');
      await expect(bpSelect).toBeVisible();
      const optionValues = await bpSelect.locator('option').evaluateAll((opts) =>
        opts.map((o) => (o as HTMLOptionElement).value).filter((v) => v.trim().length > 0)
      );
      expect(optionValues.length).toBeGreaterThan(0);
      await bpSelect.selectOption(optionValues[0]!);

      const priceInput = sellerMarket.locator('input[type="number"]').first();
      await priceInput.fill('150');
      await expect(priceInput).toHaveValue('150');

      const publishBtn = sellerMarket.getByTestId('market-publish-button');
      await expect(publishBtn).toBeEnabled();
      await publishBtn.click();
      await expect(sellerPage.getByTestId('toast-stack')).toContainText('已上架普通市场', { timeout: 60000 });

      await expect.poll(async () => {
        const data = await apiGet<{ listings: MarketListingRow[] }>(sellerPage, '/api/market/listings?status=all');
        return data.listings.filter((l) => !idsBeforePub.has(l.id) && l.priceEnergy === 150 && l.status === 'active').length;
      }, { timeout: 60000 }).toBeGreaterThanOrEqual(1);

      const afterPubListings = (await apiGet<{ listings: MarketListingRow[] }>(sellerPage, '/api/market/listings?status=all')).listings;
      const created = afterPubListings.find((l) => !idsBeforePub.has(l.id) && l.priceEnergy === 150 && l.status === 'active');
      expect(created).toBeTruthy();
      const listingId = created!.id;
      const blueprintName = created!.blueprint.name;
      const sellerLedgerPreBuy = (await apiGet<{ balance: number }>(sellerPage, '/api/market/ledger')).balance;
      expect(sellerLedgerPreBuy).toBeGreaterThanOrEqual(sellerLedgerBefore);

      // Server rejects special-zone origin blueprint on normal market listing.
      const specialListingRes = await apiSend(sellerPage, 'POST', '/api/market/listings', {
        blueprint: {
          ...created!.blueprint,
          id: `bp_e2e_special_${Date.now()}`,
          name: 'E2E Special Origin Blueprint',
          originZone: 'special'
        },
        priceEnergy: 150
      });
      expect(specialListingRes.status).toBe(400);
      expect(specialListingRes.body.error).toBe('special_zone_forbidden');

      // Buyer session in isolated context sees listing and buys it via UI.
      await openReadyPage(buyerPage, rootUrl, BUYER_TOKEN);
      await pauseSimIfRunning(buyerPage);
      const buyerSession = await apiGet<{ user: { id: string; username: string } | null }>(buyerPage, '/api/auth/session');
      expect(buyerSession.user?.username).toBe('E2EBuyer');
      await expect(buyerPage.getByTestId('zone-badge')).toContainText('普通演化区');

      const buyerLedgerBefore = (await apiGet<{ balance: number }>(buyerPage, '/api/market/ledger')).balance;
      expect(buyerLedgerBefore).toBeGreaterThanOrEqual(150);

      await openRibbonModal(buyerPage, '市场', 'modal-market');
      const buyerMarket = buyerPage.getByTestId('modal-market').getByTestId('panel-market-body');
      await expect(buyerMarket).toContainText('E2EBuyer', { timeout: 30000 });

      const listingRow = buyerMarket
        .locator('tbody tr')
        .filter({ hasText: blueprintName })
        .filter({ hasText: 'E2ESeller' })
        .filter({ has: buyerPage.getByRole('button', { name: '购买', exact: true }) })
        .first();

      await expect(async () => {
        await buyerMarket.locator('button[title="刷新市场列表"]').click();
        await expect(listingRow).toBeVisible({ timeout: 5000 });
      }).toPass({ timeout: 60000, intervals: [1000, 2000, 3000] });

      await buyerPage.screenshot({ path: shotPath('08-market-leaderboard.png') });
      await listingRow.getByRole('button', { name: '购买', exact: true }).click();

      await expect.poll(async () => {
        const data = await apiGet<{ listings: MarketListingRow[] }>(buyerPage, '/api/market/listings?status=all');
        return data.listings.find((l) => l.id === listingId)?.status ?? 'missing';
      }, { timeout: 60000 }).toBe('sold');

      const soldListing = (await apiGet<{ listings: MarketListingRow[] }>(buyerPage, '/api/market/listings?status=all')).listings.find(
        (l) => l.id === listingId
      );
      expect(soldListing?.buyerId).toBe(buyerSession.user?.id);

      await expect.poll(async () => (await apiGet<{ balance: number }>(buyerPage, '/api/market/ledger')).balance, { timeout: 30000 }).toBe(
        buyerLedgerBefore - 150
      );
      await expect.poll(async () => (await apiGet<{ balance: number }>(sellerPage, '/api/market/ledger')).balance, { timeout: 30000 }).toBe(
        sellerLedgerPreBuy + 150
      );

      // Buyer submits normal native world to diversity leaderboard.
      await closeActiveModal(buyerPage, 'modal-market');
      await openRibbonModal(buyerPage, '排行榜', 'modal-leaderboard');
      const lbPanel = buyerPage.getByTestId('modal-leaderboard').getByTestId('panel-leaderboard-body');
      await lbPanel.getByTestId('leaderboard-tab-diversity').click();
      const submitBtn = lbPanel.getByTestId('leaderboard-submit-button');
      await expect(submitBtn).toBeEnabled();
      await submitBtn.click();
      await expect(buyerPage.getByTestId('toast-stack')).toContainText('成绩已提交普通区排行榜审核', { timeout: 60000 });
      await expect.poll(async () => {
        const data = await apiGet<{ entries: Array<{ username: string }> }>(buyerPage, '/api/leaderboards?category=diversity');
        return data.entries.some((e) => e.username === 'E2EBuyer');
      }, { timeout: 60000 }).toBe(true);
      await expect(lbPanel).toContainText('E2EBuyer', { timeout: 30000 });

      // Server rejects direct leaderboard submission with zone 'special' using authenticated fetch (403).
      const specialLbRes = await apiSend(buyerPage, 'POST', '/api/leaderboards', {
        category: 'diversity',
        score: 1.25,
        speciesCount: 3,
        generationIndex: 4,
        maxCellsPerOrganism: 12,
        worldYears: 120,
        zone: 'special'
      });
      expect(specialLbRes.status).toBe(403);
      expect(specialLbRes.body.error).toBe('special_zone_forbidden');

      await closeActiveModal(buyerPage, 'modal-leaderboard');
      await expectNoErrorToasts(buyerPage);
      expect(sellerErrors).toEqual([]);
      expect(buyerErrors).toEqual([]);
    } finally {
      await sellerCtx.close();
      await buyerCtx.close();
    }
  });
});
