import { test, expect, type Page } from '@playwright/test';
import { GPF_TILE_FLAKE, PAGES, collectConsole, untolerated } from './helpers';

// Viewports fixés dans les tests : projet desktop seul (le projet mobile a son propre viewport 375x812).
const PORTRAIT = [
  { name: '375x667', width: 375, height: 667 },
  { name: '320x568', width: 320, height: 568 },
];

const HEADER_PX = 56; // 3.5rem, SiteHeader.css

async function openMap(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(PAGES.carto);
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 30_000 });
}

test.describe('Carto mobile : carte, barre de recherche, pied de page (#103, M22, M23)', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'les viewports sont fixés dans le test, projet desktop seul',
  );

  for (const vp of PORTRAIT) {
    test(`${vp.name} : la carte remplit l’écran sous l’en-tête de 56 px`, async ({ page }) => {
      const issues = collectConsole(page);
      await openMap(page, vp);
      const header = (await page.locator('header#en-tete').boundingBox())!;
      expect(header.height, 'en-tête').toBeLessThanOrEqual(HEADER_PX + 1);
      const map = (await page.locator('.map-view').boundingBox())!;
      expect(map.y, 'carte juste sous l’en-tête').toBeCloseTo(header.y + header.height, 0);
      expect(map.width).toBeCloseTo(vp.width, 0);
      // calc(100dvh - 3.5rem), avec un plancher de 20rem (320 px) pour les écrans très courts.
      expect(map.height, 'hauteur de la carte').toBeCloseTo(
        Math.max(vp.height - HEADER_PX, 320),
        0,
      );
      const canvas = (await page.locator('.map-view canvas').first().boundingBox())!;
      expect(canvas.height, 'le canevas suit la carte').toBeGreaterThan(map.height - 4);
      expect(
        untolerated(issues.errors, [
          { pattern: GPF_TILE_FLAKE, reason: 'flake GPF ponctuel de tuiles (question M-2)' },
        ]),
      ).toEqual([]);
    });

    test(`${vp.name} : le pied de page est atteignable en défilant et par le lien d’évitement`, async ({
      page,
    }) => {
      await openMap(page, vp);
      const footer = page.getByRole('contentinfo');
      // Défilement réel du document : la page est plus haute que l'écran, le pied de page replié est sous la carte.
      const dims = await page.evaluate(() => ({
        h: document.documentElement.scrollHeight,
        v: window.innerHeight,
      }));
      expect(dims.h, 'la page défile').toBeGreaterThan(dims.v);
      await expect(footer).not.toBeInViewport();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      await expect(footer).toBeInViewport();
      const toggle = footer.getByRole('button', { name: 'Haut de page' });
      await expect(toggle).toBeInViewport();
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(footer).not.toBeInViewport();
      // Lien d'évitement : Tab depuis le haut de page, activation, le pied de page est à l'écran.
      // Les liens d'évitement (Contenu, Pied de page) sont les premiers éléments de la tabulation.
      const skip = page.getByRole('link', { name: 'Pied de page', exact: true });
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(skip).toBeFocused();
      await expect(skip).toBeInViewport();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/#footer$/);
      await expect(footer).toBeInViewport();
    });

    test(`${vp.name} : barre de recherche pleine largeur, « Avancée » visible, colonnes sous la barre, boutons cliquables`, async ({
      page,
    }) => {
      await openMap(page, vp);
      const widget = page.locator('[id^="GPsearchEngine-Advanced-"]').first();
      await expect(widget).toBeVisible();
      const map = (await page.locator('.map-view').boundingBox())!;
      const bar = (await widget.boundingBox())!;
      expect(bar.x, 'barre : bord gauche (1w)').toBeGreaterThanOrEqual(map.x);
      expect(bar.x + bar.width, 'barre : bord droit dans l’écran').toBeLessThanOrEqual(
        vp.width + 0.5,
      );
      expect(bar.width, 'barre pleine largeur').toBeGreaterThan(vp.width - 24);
      // Libellé « Avancée » visible (pas seulement l'icône).
      const avancee = page.getByRole('button', { name: 'Recherche avancée' });
      await expect(avancee).toBeVisible();
      await expect(avancee.getByText('Avancée')).toBeVisible();
      const label = (await avancee.getByText('Avancée').boundingBox())!;
      expect(label.x + label.width).toBeLessThanOrEqual(vp.width + 0.5);
      // Colonnes de boutons sous la barre.
      for (const id of ['#position-container-top-left', '#position-container-top-right']) {
        const col = page.locator(id);
        const first = (await col.locator('button:visible').first().boundingBox())!;
        expect(first.y, `${id} sous la barre`).toBeGreaterThanOrEqual(bar.y + bar.height - 2);
      }
      // « Annoter la carte » et « Afficher tous les outils » : dans l'écran, cliquables.
      const annoter = page.getByRole('button', { name: 'Annoter la carte', exact: true });
      const tous = page.getByRole('button', { name: 'Afficher tous les outils', exact: true });
      for (const b of [annoter, tous]) {
        await expect(b).toBeVisible();
        const box = (await b.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 0.5);
        expect(box.y + box.height, 'dans la carte').toBeLessThanOrEqual(map.y + map.height + 0.5);
        // Le point central du bouton est bien le bouton (pas recouvert par un autre contrôle).
        const hit = await b.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return el === top || el.contains(top);
        });
        expect(hit, 'bouton non recouvert').toBe(true);
      }
      await annoter.click();
      await expect(annoter).toHaveAttribute('aria-pressed', 'true');
      // Le panneau d'annotation recouvre les colonnes (plein écran sur mobile) : rechargement avant le second bouton.
      await page.reload();
      await expect(page.locator('canvas').first()).toBeVisible({ timeout: 30_000 });
      await tous.click();
      await expect(tous).toHaveAttribute('aria-pressed', 'true');
    });
  }
});

test.describe('Carto : pied de page replié (M23, remplace « une ligne 1000-1440 px » et « Haut de page » en icône seule)', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'les viewports sont fixés dans le test, projet desktop seul',
  );

  for (const width of [1000, 1100, 1280, 1440]) {
    test(`${width} px : barre repliée de 40 px sur une ligne, bouton à droite`, async ({
      page,
    }) => {
      await openMap(page, { width, height: 900 });
      const footer = page.getByRole('contentinfo');
      const box = (await footer.boundingBox())!;
      expect(box.height, 'barre repliée').toBeLessThanOrEqual(41);
      expect(box.height).toBeGreaterThanOrEqual(39);
      const toggle = footer.getByRole('button', { name: 'Haut de page' });
      const t = (await toggle.boundingBox())!;
      expect(t.width, 'icône seule (carré de 2rem)').toBeLessThanOrEqual(33);
      expect(t.x + t.width, 'bouton au bord droit').toBeGreaterThan(width - 40);
      // Pas de texte visible dans le bouton : le nom accessible vient de `title`.
      expect(((await toggle.textContent()) ?? '').trim()).toBe('');
      await expect(toggle).toHaveAttribute('title', 'Haut de page');
      // Corps, partenaires et licence masqués.
      await expect(footer.locator('.fr-footer__partners')).toBeHidden();
      await expect(footer.locator('.fr-footer__body')).toBeHidden();
      const doc = await page.evaluate(() => ({
        h: document.documentElement.scrollHeight,
        v: window.innerHeight,
        w: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
      expect(doc.h, 'pas de défilement de page').toBeLessThanOrEqual(doc.v + 1);
      expect(doc.w, 'pas de débordement horizontal').toBeLessThanOrEqual(0);
    });
  }

  test('déplier et replier au clavier, noms accessibles, focus conservé', async ({ page }) => {
    await openMap(page, { width: 1280, height: 900 });
    const footer = page.getByRole('contentinfo');
    const ouvrir = footer.getByRole('button', { name: 'Haut de page' });
    await ouvrir.focus();
    await expect(ouvrir).toHaveAttribute('aria-expanded', 'false');
    await expect(ouvrir).toHaveAttribute('aria-controls', 'footer');
    await page.keyboard.press('Enter');
    const fermer = footer.getByRole('button', { name: 'Fermer' });
    await expect(fermer).toHaveAttribute('aria-expanded', 'true');
    await expect(fermer).toBeFocused();
    await expect(footer.locator('.fr-footer__partners')).toBeVisible();
    expect(
      await footer.evaluate((el) => (el as HTMLElement).getBoundingClientRect().height),
      'pied de page déplié plus haut que la barre',
    ).toBeGreaterThan(100);
    await page.keyboard.press('Space');
    const rouvrir = footer.getByRole('button', { name: 'Haut de page' });
    await expect(rouvrir).toHaveAttribute('aria-expanded', 'false');
    await expect(rouvrir).toBeFocused();
    await expect(footer.locator('.fr-footer__partners')).toBeHidden();
    await expect
      .poll(() => footer.evaluate((el) => (el as HTMLElement).getBoundingClientRect().height))
      .toBeLessThanOrEqual(41);
  });
});
