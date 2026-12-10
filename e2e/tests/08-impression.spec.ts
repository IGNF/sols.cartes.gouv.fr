import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { collectConsole, GPF_TILE_FLAKE, OUT_DIR, PAGES, untolerated } from './helpers';

// Fenêtre « Imprimer une carte » (PR #116, port de l'export de guichet-collaboratif).
const VIEWPORTS = [
  { name: '1280x800', width: 1280, height: 800 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '375x667', width: 375, height: 667 },
  { name: '320x568', width: 320, height: 568 },
] as const;

const TOLERATED = [
  { pattern: /Greyscale only implemented/, reason: 'geopf LayerSwitcher (§10.4 point 8)' },
  { pattern: GPF_TILE_FLAKE, reason: 'flake GPF M-2' },
];

async function openPrint(page: Page): Promise<{ opener: Locator; dialog: Locator }> {
  await page.goto(PAGES.carto);
  await expect(page.locator('.map-view canvas').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState('load');
  const opener = page.getByRole('button', { name: 'Imprimer', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Imprimer une carte' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.print-modal__map canvas').first()).toBeAttached({
    timeout: 20_000,
  });
  // Fin de la transition d'ouverture DSFR (opacité 1) : captures et axe sur la fenêtre opaque.
  await expect
    .poll(() =>
      page.evaluate(
        () => getComputedStyle(document.getElementById('imprimer-la-carte')!).opacity,
      ),
    )
    .toBe('1');
  return { opener, dialog };
}

test.describe('Fenêtre « Imprimer une carte »', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'les viewports sont fixés dans le test, projet desktop seul',
  );
  mkdirSync(OUT_DIR, { recursive: true });

  for (const vp of VIEWPORTS) {
    test(`${vp.name} : tient dans l'écran, bouton d'export atteignable, axe, Échap`, async ({
      page,
    }) => {
      const issues = collectConsole(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const { opener, dialog } = await openPrint(page);
      const exportButton = dialog.getByRole('button', { name: 'Imprimer la carte' });
      await expect(exportButton).toBeEnabled({ timeout: 20_000 });

      // Pas de débordement horizontal (document ni fenêtre).
      const metrics = await page.evaluate(() => {
        const d = document.querySelector('#imprimer-la-carte .fr-modal__body') as HTMLElement;
        const r = d.getBoundingClientRect();
        return {
          docScroll: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          left: r.left,
          right: r.right,
          bodyScrollW: d.scrollWidth,
          bodyClientW: d.clientWidth,
        };
      });
      expect(metrics.docScroll, 'défilement horizontal du document').toBeLessThanOrEqual(
        metrics.innerWidth,
      );
      expect(metrics.left).toBeGreaterThanOrEqual(0);
      expect(metrics.right).toBeLessThanOrEqual(metrics.innerWidth + 1);
      expect(metrics.bodyScrollW, 'débordement horizontal du corps').toBeLessThanOrEqual(
        metrics.bodyClientW + 1,
      );

      // Le bouton d'export est atteignable (dans le viewport, après défilement de la fenêtre).
      await exportButton.scrollIntoViewIfNeeded();
      const box = await exportButton.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 1);
      expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height + 1);

      await page.screenshot({
        path: `${OUT_DIR}/impression-${vp.name}.jpg`,
        type: 'jpeg',
        quality: 70,
      });

      const { violations } = await new AxeBuilder({ page }).include('#imprimer-la-carte').analyze();
      writeFileSync(
        `${OUT_DIR}/axe-impression-${vp.name}.json`,
        JSON.stringify(
          violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.length,
            help: v.help,
            sample: v.nodes[0]?.target,
          })),
          null,
          2,
        ),
      );
      expect(violations, JSON.stringify(violations.map((v) => `${v.id}:${v.impact}`))).toEqual([]);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
      expect(untolerated(issues.errors, TOLERATED)).toEqual([]);
    });
  }

  test('ordre de tabulation : mise en page, dimensions, marge, titre, cases, format, aperçu, export', async ({
    page,
  }) => {
    const { dialog } = await openPrint(page);
    await expect(dialog.getByRole('button', { name: 'Imprimer la carte' })).toBeEnabled({
      timeout: 20_000,
    });
    await dialog.getByRole('radio', { name: 'Portrait' }).focus();
    const order: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const label = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement | null;
        if (!e) return 'none';
        const inDialog = !!e.closest('#imprimer-la-carte');
        const name =
          (e as HTMLInputElement).labels?.[0]?.textContent?.trim() ||
          e.getAttribute('aria-label') ||
          e.textContent?.trim() ||
          e.tagName;
        return `${inDialog ? '' : 'HORS:'}${name}`;
      });
      order.push(label);
      await page.keyboard.press('Tab');
    }
    const idx = (re: RegExp) => order.findIndex((o) => re.test(o));
    expect(
      order.every((o) => !o.startsWith('HORS:')),
      order.join(' > '),
    ).toBe(true);
    const seq = [
      /Portrait|Paysage/,
      /Dimensions/,
      /Marge/,
      /Titre de la carte/,
      /Désactiver le titre/,
      /Désactiver l.échelle/,
      /Format d.export/,
      /Aperçu de la carte/,
      /Imprimer la carte/,
    ].map(idx);
    expect(
      seq.every((i) => i >= 0),
      order.join(' > '),
    ).toBe(true);
    expect(
      [...seq].sort((a, b) => a - b),
      `ordre : ${order.join(' > ')}`,
    ).toEqual(seq);
  });

  test('le focus reste dans la fenêtre (Maj+Tab depuis le premier contrôle)', async ({ page }) => {
    const { dialog } = await openPrint(page);
    await dialog.getByRole('radio', { name: 'Portrait' }).focus();
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+Tab');
    const inside = await page.evaluate(
      () => !!document.activeElement?.closest('#imprimer-la-carte'),
    );
    expect(inside).toBe(true);
  });

  test('le bouton Fermer ferme la fenêtre et rend le focus à « Imprimer »', async ({ page }) => {
    const { opener, dialog } = await openPrint(page);
    await dialog.getByRole('button', { name: 'Fermer' }).click();
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  for (const [format, ext, magic] of [
    ['PNG', 'png', '\x89PNG'],
    ['JPEG', 'jpeg', '\xff\xd8\xff'],
    ['PDF', 'pdf', '%PDF'],
  ] as const) {
    test(`export ${format} : fichier non vide et « Export réussi »`, async ({ page }, testInfo) => {
      const issues = collectConsole(page);
      const { dialog } = await openPrint(page);
      const button = dialog.getByRole('button', { name: 'Imprimer la carte' });
      await expect(button).toBeEnabled({ timeout: 20_000 });
      await dialog.getByRole('combobox', { name: 'Format d’export' }).selectOption(format);
      const download = page.waitForEvent('download', { timeout: 30_000 });
      await button.click();
      const file = await download;
      expect(file.suggestedFilename()).toBe(`carte-des-sols.${ext}`);
      const path = testInfo.outputPath(`carte.${ext}`);
      await file.saveAs(path);
      expect(statSync(path).size).toBeGreaterThan(1000);
      expect(readFileSync(path).subarray(0, magic.length).toString('latin1')).toBe(magic);
      await expect(dialog.getByText('Export réussi')).toBeVisible();
      expect(untolerated(issues.errors, TOLERATED)).toEqual([]);
    });
  }

  test('titre et échelle : cases, champ désactivé, aperçu mis à jour', async ({ page }) => {
    const { dialog } = await openPrint(page);
    const title = dialog.getByRole('textbox', { name: 'Titre de la carte' });
    const hideTitle = dialog.getByRole('checkbox', { name: 'Désactiver le titre' });
    const hideScale = dialog.getByRole('checkbox', { name: 'Désactiver l’échelle' });
    const previewTitle = dialog.locator('.print-modal__title');
    const scale = dialog.locator('.print-preview-scale-line');

    await expect(title).toHaveValue('Carte des sols');
    await expect(previewTitle).toHaveText('Carte des sols');
    await title.fill('Mon titre');
    await expect(previewTitle).toHaveText('Mon titre');
    await expect(scale).toBeVisible();

    await hideTitle.check({ force: true });
    await expect(title).toBeDisabled();
    await expect(previewTitle).toHaveCount(0);
    await hideTitle.uncheck({ force: true });
    await expect(previewTitle).toHaveText('Mon titre');

    await hideScale.check({ force: true });
    await expect(scale).toBeHidden();
    await hideScale.uncheck({ force: true });
    await expect(scale).toBeVisible();
  });

  test('orientation, papier et marge : l’aperçu change de proportions', async ({ page }) => {
    const { dialog } = await openPrint(page);
    const paper = dialog.locator('.print-modal__paper');
    const ratio = async () => {
      const b = await paper.boundingBox();
      return b!.width / b!.height;
    };
    await dialog.getByText('Portrait', { exact: true }).click();
    expect(await ratio()).toBeLessThan(1);
    await dialog.getByText('Paysage', { exact: true }).click();
    expect(await ratio()).toBeGreaterThan(1);
    await dialog.getByRole('combobox', { name: 'Dimensions' }).selectOption({ index: 1 });
    await dialog.getByRole('combobox', { name: 'Marge' }).selectOption('10');
    await expect(paper).toBeVisible();
  });
});
