import Collection from 'ol/Collection';
import ScaleLine from 'ol/control/ScaleLine';
import type BaseLayer from 'ol/layer/Base';
import LayerGroup from 'ol/layer/Group';
import ImageLayer from 'ol/layer/Image';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import VectorTileLayer from 'ol/layer/VectorTile';
import OlMap from 'ol/Map';
import VectorSource from 'ol/source/Vector';
import XYZ from 'ol/source/XYZ';
import View from 'ol/View';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRINT_DOWNLOAD_REVOKE_DELAY_MS } from '../config/map';
import {
  canvasToBlob,
  cloneLayers,
  composePrintCanvas,
  createPreviewMap,
  disposePreviewMap,
  downloadBlob,
  exportFileName,
  exportPrintMap,
  fileSlug,
  followMainMapLayers,
  layersShown,
  MapExportError,
  mapArea,
  pageToPdf,
  paperSizeMm,
  paperSizePx,
  PRINT_SCALE_LINE_CLASS,
  readScaleBar,
  renderMapCanvas,
} from './exportMap';

const pdf = vi.hoisted(() => ({
  addPage: vi.fn(),
  embedJpg: vi.fn(),
  drawImage: vi.fn(),
}));

vi.mock('pdf-lib', () => ({
  PDFDocument: {
    create: () =>
      Promise.resolve({
        addPage: (size: [number, number]) => {
          pdf.addPage(size);
          return { getWidth: () => size[0], getHeight: () => size[1], drawImage: pdf.drawImage };
        },
        embedJpg: (bytes: Uint8Array) => {
          pdf.embedJpg(bytes);
          return Promise.resolve('jpeg');
        },
        save: () => Promise.resolve(new Uint8Array([37, 80, 68, 70])),
      }),
  },
}));

/** A 2D context recording what is drawn (jsdom has no canvas). */
function fakeContext() {
  return {
    fillRect: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    setTransform: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    font: '',
    textAlign: '',
    textBaseline: '',
    globalAlpha: 1,
  };
}

describe('fileSlug / exportFileName', () => {
  it('fabrique un nom de fichier sans accent ni espace, avec l’extension du format', () => {
    expect(fileSlug('Carte des sols : Loiret (2026)')).toBe('carte-des-sols-loiret-2026');
    expect(fileSlug('Épaisseur d’humus')).toBe('epaisseur-d-humus');
    expect(fileSlug('   ')).toBe('carte');
    expect(exportFileName('Carte des sols', 'PNG')).toBe('carte-des-sols.png');
    expect(exportFileName('Carte des sols', 'JPEG')).toBe('carte-des-sols.jpeg');
    expect(exportFileName('', 'PDF')).toBe('carte.pdf');
  });
});

describe('dimensions du papier', () => {
  it('donne la taille en mm selon l’orientation, et en pixels à 120 dpi', () => {
    expect(paperSizeMm('A4', 'portrait')).toEqual([210, 297]);
    expect(paperSizeMm('A4', 'landscape')).toEqual([297, 210]);
    expect(paperSizeMm('B5', 'portrait')).toEqual([176, 250]);
    expect(paperSizePx('A4', 'portrait', 1)).toEqual([992, 1403]);
    expect(paperSizePx('A4', 'landscape', 2)).toEqual([2806, 1984]);
  });

  it('place la carte sous le bandeau de titre, dans les marges', () => {
    const withTitle = mapArea(
      { orientation: 'portrait', paper: 'A4', marginMm: 10, title: 'Titre' },
      1,
    );
    expect(withTitle.paper).toEqual([992, 1403]);
    expect(withTitle.x).toBe(47);
    expect(withTitle.y).toBe(47 + 47);
    expect(withTitle.w).toBe(992 - 94);
    expect(withTitle.h).toBe(1403 - 94 - 47);
    const bare = mapArea({ orientation: 'portrait', paper: 'A4', marginMm: 0, title: '  ' }, 1);
    expect(bare).toMatchObject({ x: 0, y: 0, w: 992, h: 1403 });
  });
});

describe('cloneLayers', () => {
  it('copie les couches, masquées et groupes compris, avec leur source, visibilité et opacité', () => {
    const tileSource = new XYZ();
    const vectorSource = new VectorSource();
    const tile = new TileLayer({ source: tileSource, opacity: 0.5, zIndex: 1 });
    const vector = new VectorLayer({ source: vectorSource });
    const hidden = new TileLayer({ source: new XYZ(), visible: false });
    const group = new LayerGroup({
      layers: [new ImageLayer({}), new VectorTileLayer({}), new TileLayer({ visible: false })],
    });
    const emptyGroup = new LayerGroup({ layers: [new TileLayer({ visible: false })] });
    const registry = new WeakMap();
    const clones = cloneLayers([tile, hidden, vector, group, emptyGroup], registry);
    expect(clones).toHaveLength(5);
    const [tileClone, hiddenClone, vectorClone, groupClone] = clones;
    expect(hiddenClone?.getVisible()).toBe(false);
    expect(registry.get(tile)).toBe(tileClone);
    expect(registry.get(group)).toBe(groupClone);
    expect(tileClone).toBeInstanceOf(TileLayer);
    expect(tileClone).not.toBe(tile);
    expect((tileClone as TileLayer).getSource()).toBe(tileSource);
    expect(tileClone?.getOpacity()).toBe(0.5);
    expect(tileClone?.getZIndex()).toBe(1);
    expect((vectorClone as VectorLayer).getSource()).toBe(vectorSource);
    expect((groupClone as LayerGroup).getLayers().getLength()).toBe(3);
  });
});

describe('layersShown', () => {
  const map = (layers: BaseLayer[]) => ({ getLayers: () => ({ getArray: () => layers }) }) as OlMap;

  it('distingue aucune couche, couches toutes masquées et au moins une couche visible', () => {
    expect(layersShown(map([]))).toBe('none');
    expect(layersShown(map([new LayerGroup()]))).toBe('none');
    expect(layersShown(map([new TileLayer({ visible: false })]))).toBe('hidden');
    // A visible layer in a hidden group is not shown.
    const hiddenGroup = new LayerGroup({ visible: false, layers: [new TileLayer()] });
    expect(layersShown(map([hiddenGroup]))).toBe('hidden');
    expect(layersShown(map([hiddenGroup, new TileLayer()]))).toBe('visible');
  });
});

describe('createPreviewMap', () => {
  it('reprend la vue et les couches de la carte, avec une échelle pour seul contrôle', () => {
    // OpenLayers observes its target's size; jsdom has no ResizeObserver.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const source = new XYZ();
    const main = new OlMap({
      layers: [new TileLayer({ source })],
      view: new View({ center: [1000, 2000], zoom: 7, rotation: 0.5 }),
    });
    const target = document.createElement('div');
    const { previewMap, scaleControl, dispose } = createPreviewMap(target, main);
    expect(previewMap.getTargetElement()).toBe(target);
    expect(previewMap.getView().getCenter()).toEqual([1000, 2000]);
    expect(previewMap.getView().getZoom()).toBe(7);
    expect(previewMap.getView().getRotation()).toBe(0.5);
    expect(previewMap.getControls().getArray()).toEqual([scaleControl]);
    expect(scaleControl).toBeInstanceOf(ScaleLine);
    expect((previewMap.getLayers().item(0) as TileLayer).getSource()).toBe(source);
    const clone = previewMap.getAllLayers()[0];
    dispose();
    expect(previewMap.getTargetElement()).toBeNull();
    expect(clone?.getSource()).toBeNull();
    main.dispose();
    vi.unstubAllGlobals();
  });

  it('libère les couches copiées sans toucher aux sources partagées ni à la carte principale', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const tileSource = new XYZ();
    const vectorSource = new VectorSource();
    const mainTile = new TileLayer({ source: tileSource });
    const mainVector = new VectorLayer({ source: vectorSource });
    const main = new OlMap({
      layers: [mainTile, new LayerGroup({ layers: [mainVector] })],
      view: new View({ center: [0, 0], zoom: 5 }),
    });
    const listeners = () => [
      tileSource.getListeners('change')?.length ?? 0,
      vectorSource.getListeners('change')?.length ?? 0,
    ];
    const before = listeners();
    for (let i = 0; i < 3; i += 1) {
      const preview = createPreviewMap(document.createElement('div'), main);
      expect(listeners()).toEqual(before.map((count) => count + 1));
      if (i < 2) preview.dispose();
      else disposePreviewMap(preview.previewMap);
      expect(preview.previewMap.getTargetElement()).toBeNull();
    }
    expect(listeners()).toEqual(before);
    expect(mainTile.getSource()).toBe(tileSource);
    expect(mainVector.getSource()).toBe(vectorSource);
    expect(tileSource.getState()).toBe('ready');
    main.dispose();
    vi.unstubAllGlobals();
  });
});

describe('followMainMapLayers', () => {
  beforeEach(() => {
    // OpenLayers creates a ResizeObserver with every map; jsdom has none.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Main and preview maps without target (no rendering). */
  function maps(layers: BaseLayer[] = []) {
    const main = new OlMap({ layers, view: new View({ center: [0, 0], zoom: 5 }) });
    const preview = new OlMap({ view: new View({ center: [0, 0], zoom: 5 }) });
    return { main, preview };
  }
  /** Sources of the preview's visible layers (as layersShown reads them). */
  const shownSources = (map: OlMap) =>
    map
      .getAllLayers()
      .filter((layer) => layer.getVisible())
      .map((layer) => layer.getSource());

  it('ajoute à l’aperçu le fond arrivé après l’ouverture (aperçu resté vide auparavant)', () => {
    const { main, preview } = maps();
    const changes: string[] = [];
    const stop = followMainMapLayers(preview, main, (change) => changes.push(change));
    expect(preview.getLayers().getLength()).toBe(0);
    const base = new TileLayer({ source: new XYZ() });
    main.addLayer(base);
    expect(shownSources(preview)).toEqual([base.getSource()]);
    expect(preview.getAllLayers()[0]).not.toBe(base);
    expect(changes).toEqual(['rebuilt', 'rebuilt']);
    stop();
  });

  it('met à jour en place la copie : visibilité, opacité, zIndex, sans la recréer', () => {
    const base = new TileLayer({ source: new XYZ() });
    const overlay = new TileLayer({ source: new XYZ() });
    const { main, preview } = maps([base, overlay]);
    const changes: string[] = [];
    const stop = followMainMapLayers(preview, main, (change) => changes.push(change));
    const [, overlayCopy] = preview.getAllLayers();
    overlay.setVisible(false);
    expect(shownSources(preview)).toEqual([base.getSource()]);
    overlay.setVisible(true);
    overlay.setOpacity(0.4);
    overlay.setZIndex(7);
    expect(preview.getAllLayers()[1]).toBe(overlayCopy);
    expect(overlayCopy?.getOpacity()).toBe(0.4);
    expect(overlayCopy?.getZIndex()).toBe(7);
    expect(overlayCopy?.getSource()).toBe(overlay.getSource());
    expect(changes).toEqual(['rebuilt', 'updated', 'updated', 'updated', 'updated']);
    // A property that does not change the drawing: nothing.
    overlay.set('title', 'Stocks de carbone');
    expect(changes).toHaveLength(5);
    stop();
  });

  it('recopie sur un changement de structure : retrait, groupe, source, liste du groupe, groupe de la carte', () => {
    const base = new TileLayer({ source: new XYZ() });
    const overlay = new TileLayer({ source: new XYZ() });
    const { main, preview } = maps([base, overlay]);
    const stop = followMainMapLayers(preview, main);
    main.removeLayer(base);
    expect(shownSources(preview)).toEqual([overlay.getSource()]);
    const inGroup = new TileLayer({ source: new XYZ() });
    const group = new LayerGroup();
    main.addLayer(group);
    group.getLayers().push(inGroup);
    expect(shownSources(preview)).toEqual([overlay.getSource(), inGroup.getSource()]);
    const replaced = new XYZ();
    overlay.setSource(replaced);
    expect(shownSources(preview)).toEqual([replaced, inGroup.getSource()]);
    const other = new TileLayer({ source: new XYZ() });
    group.setLayers(new Collection<BaseLayer>([other]));
    expect(shownSources(preview)).toEqual([replaced, other.getSource()]);
    const fresh = new TileLayer({ source: new XYZ() });
    main.setLayerGroup(new LayerGroup({ layers: [fresh] }));
    expect(shownSources(preview)).toEqual([fresh.getSource()]);
    main.addLayer(new TileLayer({ source: new XYZ() }));
    expect(preview.getAllLayers()).toHaveLength(2);
    stop();
  });

  it('libère les copies remplacées, et ne suit plus rien une fois arrêté', () => {
    const source = new XYZ();
    const base = new TileLayer({ source });
    const { main, preview } = maps([base]);
    const before = source.getListeners('change')?.length ?? 0;
    const stop = followMainMapLayers(preview, main);
    const firstCopy = preview.getAllLayers()[0];
    main.addLayer(new TileLayer({ source: new XYZ() }));
    expect(preview.getAllLayers()[0]).not.toBe(firstCopy);
    expect(firstCopy?.getSource()).toBeNull();
    expect(source.getListeners('change')?.length ?? 0).toBe(before + 1);
    stop();
    main.addLayer(new TileLayer({ source: new XYZ() }));
    base.setOpacity(0.2);
    expect(preview.getAllLayers()).toHaveLength(2);
    expect(preview.getAllLayers()[0]?.getOpacity()).toBe(1);
  });
});

describe('readScaleBar', () => {
  it('lit le texte et la largeur relative de l’échelle de l’aperçu', () => {
    const target = document.createElement('div');
    target.innerHTML = `<div class="${PRINT_SCALE_LINE_CLASS}"><div class="${PRINT_SCALE_LINE_CLASS}-inner" style="width: 80px">2 km</div></div>`;
    const map = { getTargetElement: () => target, getSize: () => [400, 300] } as unknown as OlMap;
    expect(readScaleBar(map)).toEqual({ text: '2 km', widthRatio: 0.2 });
  });

  it('prend une largeur par défaut si l’échelle n’a pas de largeur, rien sans échelle', () => {
    const target = document.createElement('div');
    const map = { getTargetElement: () => target, getSize: () => [400, 300] } as unknown as OlMap;
    expect(readScaleBar(map)).toBeNull();
    target.innerHTML = `<div class="${PRINT_SCALE_LINE_CLASS}-inner">1 km</div>`;
    expect(readScaleBar(map)).toEqual({ text: '1 km', widthRatio: 0.15 });
  });
});

describe('renderMapCanvas', () => {
  it('rejette une carte sans fenêtre ou sans taille', async () => {
    const noViewport = {
      getViewport: () => undefined,
      once: vi.fn(),
      renderSync: vi.fn(),
    } as unknown as OlMap;
    await expect(renderMapCanvas(noViewport)).rejects.toThrow('affichée');
    const noSize = {
      getViewport: () => document.createElement('div'),
      getSize: () => undefined,
      once: (_event: string, listener: () => void) => listener(),
      renderSync: vi.fn(),
    } as unknown as OlMap;
    await expect(renderMapCanvas(noSize)).rejects.toBeInstanceOf(MapExportError);
  });

  it('abandonne si la carte ne finit jamais son rendu (tuile GPF sans réponse)', async () => {
    vi.useFakeTimers();
    const stuck = {
      getViewport: () => document.createElement('div'),
      once: vi.fn(() => ({ target: null, type: 'rendercomplete', listener: () => {} })),
      renderSync: vi.fn(),
    } as unknown as OlMap;
    const result = renderMapCanvas(stuck, 1000);
    vi.advanceTimersByTime(1000);
    await expect(result).rejects.toThrow('à temps');
    vi.useRealTimers();
  });

  it('compose les canvas des couches avec leur opacité et leur transformation', async () => {
    const context = fakeContext();
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const viewport = document.createElement('div');
    viewport.innerHTML =
      '<div class="ol-layer" style="opacity: 0.5; background-color: red"><canvas width="10" height="10" style="transform: matrix(1, 0, 0, 1, 5, 6)"></canvas></div><div class="ol-layer"><canvas width="0"></canvas></div>';
    const map = {
      getViewport: () => viewport,
      getSize: () => [10, 10],
      once: (_event: string, listener: () => void) => listener(),
      renderSync: vi.fn(),
    } as unknown as OlMap;
    const canvas = await renderMapCanvas(map, 1000, 1);
    expect(canvas.width).toBe(10);
    expect(context.drawImage).toHaveBeenCalledTimes(1);
    expect(context.setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 5, 6);
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 10, 10);
    getContext.mockRestore();
  });

  it('rend en pixels physiques : taille et transformation multipliées par le pixelRatio', async () => {
    const context = fakeContext();
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const viewport = document.createElement('div');
    // OpenLayers draws a layer at size × pixelRatio and scales its canvas back by 1 / pixelRatio.
    viewport.innerHTML =
      '<div class="ol-layer"><canvas width="20" height="16" style="transform: matrix(0.5, 0, 0, 0.5, 3, 4)"></canvas></div><div class="ol-layer"><canvas width="20" height="16"></canvas></div>';
    const map = {
      getViewport: () => viewport,
      getSize: () => [10, 8],
      once: (_event: string, listener: () => void) => listener(),
      renderSync: vi.fn(),
    } as unknown as OlMap;
    const canvas = await renderMapCanvas(map, 1000, 2);
    expect([canvas.width, canvas.height]).toEqual([20, 16]);
    expect(context.setTransform).toHaveBeenNthCalledWith(1, 1, 0, 0, 1, 6, 8);
    expect(context.setTransform).toHaveBeenNthCalledWith(2, 2, 0, 0, 2, 0, 0);
    getContext.mockRestore();
  });
});

describe('composePrintCanvas', () => {
  let context: ReturnType<typeof fakeContext>;
  beforeEach(() => {
    context = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('dessine la page blanche, le titre, la carte dans sa zone et l’échelle', () => {
    const mapCanvas = document.createElement('canvas');
    const page = composePrintCanvas(
      mapCanvas,
      {
        orientation: 'landscape',
        paper: 'A4',
        marginMm: 5,
        title: 'Carte des sols',
        scaleBar: { text: '5 km', widthRatio: 0.2 },
      },
      1,
    );
    expect([page.width, page.height]).toEqual([1403, 992]);
    expect(context.fillRect).toHaveBeenNthCalledWith(1, 0, 0, 1403, 992);
    expect(context.fillText).toHaveBeenCalledWith(
      'Carte des sols',
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    );
    const area = mapArea(
      { orientation: 'landscape', paper: 'A4', marginMm: 5, title: 'Carte des sols' },
      1,
    );
    expect(context.drawImage).toHaveBeenCalledWith(mapCanvas, area.x, area.y, area.w, area.h);
    expect(context.fillText).toHaveBeenCalledWith('5 km', expect.any(Number), expect.any(Number));
    expect(context.stroke).toHaveBeenCalled();
  });

  it('ne dessine ni titre ni échelle quand ils sont désactivés', () => {
    composePrintCanvas(
      document.createElement('canvas'),
      { orientation: 'portrait', paper: 'A3', marginMm: 0, title: '', scaleBar: null },
      1,
    );
    expect(context.fillText).not.toHaveBeenCalled();
    expect(context.stroke).not.toHaveBeenCalled();
  });
});

describe('encodage et téléchargement', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('encode un canvas, et échoue si le navigateur ne rend pas d’image', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    const toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementationOnce((callback) => callback(blob))
      .mockImplementationOnce((callback) => callback(null));
    const canvas = document.createElement('canvas');
    await expect(canvasToBlob(canvas, 'image/png')).resolves.toBe(blob);
    await expect(canvasToBlob(canvas, 'image/png')).rejects.toBeInstanceOf(MapExportError);
    expect(toBlob).toHaveBeenCalledTimes(2);
  });

  it('rejette l’encodage d’un canvas « taint » (tuile sans CORS)', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(() => {
      throw new DOMException('Tainted canvases may not be exported.', 'SecurityError');
    });
    await expect(canvasToBlob(document.createElement('canvas'), 'image/png')).rejects.toThrow(
      'Tainted',
    );
  });

  it('produit un PDF d’une page au format du papier, l’image en JPEG', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type) =>
      callback(new Blob(['jpeg'], { type })),
    );
    const result = await pageToPdf(document.createElement('canvas'), 'A4', 'landscape');
    expect(result.type).toBe('application/pdf');
    const [width, height] = pdf.addPage.mock.calls[0]?.[0] as [number, number];
    expect(width).toBeCloseTo(841.89, 1);
    expect(height).toBeCloseTo(595.28, 1);
    expect(pdf.drawImage).toHaveBeenCalledWith('jpeg', { x: 0, y: 0, width, height });
  });

  it('déclenche un téléchargement par un lien temporaire puis libère l’URL', () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => 'blob:carte');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(`${this.download} ${this.href}`);
    });
    downloadBlob(new Blob(['x']), 'carte.png');
    expect(names).toEqual(['carte.png blob:carte']);
    expect(document.querySelector('a[download]')).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(PRINT_DOWNLOAD_REVOKE_DELAY_MS);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:carte');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

describe('exportPrintMap', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rend l’aperçu, met la page en forme et la télécharge au format choisi', async () => {
    const context = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    const types: (string | undefined)[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type) => {
      types.push(type);
      callback(new Blob(['x'], { type }));
    });
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() }),
    );
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
    const target = document.createElement('div');
    target.innerHTML = `<div class="${PRINT_SCALE_LINE_CLASS}-inner" style="width: 50px">1 km</div>`;
    const preview = {
      getLayers: () => ({ getArray: () => [new TileLayer()] }),
      getViewport: () => document.createElement('div'),
      getTargetElement: () => target,
      getSize: () => [200, 300],
      once: (_event: string, listener: () => void) => listener(),
      renderSync: vi.fn(),
    } as unknown as OlMap;
    const options = {
      orientation: 'portrait',
      paper: 'A4',
      marginMm: 5,
      title: '',
      showScale: true,
      fileTitle: 'Carte des sols',
    } as const;
    await expect(exportPrintMap(preview, { ...options, format: 'JPEG' }, 1)).resolves.toBe(
      'carte-des-sols.jpeg',
    );
    await exportPrintMap(preview, { ...options, format: 'PDF' }, 1);
    expect(types).toEqual(['image/jpeg', 'image/jpeg']);
    expect(downloads).toEqual(['carte-des-sols.jpeg', 'carte-des-sols.pdf']);
    expect(context.fillText).toHaveBeenCalledWith('1 km', expect.any(Number), expect.any(Number));
  });

  it('refuse d’exporter un aperçu sans couche (page blanche)', async () => {
    const renderSync = vi.fn();
    const empty = {
      getLayers: () => ({ getArray: () => [new TileLayer({ visible: false })] }),
      renderSync,
    } as unknown as OlMap;
    await expect(
      exportPrintMap(
        empty,
        {
          orientation: 'portrait',
          paper: 'A4',
          marginMm: 5,
          title: '',
          showScale: false,
          fileTitle: 'Carte',
          format: 'PNG',
        },
        1,
      ),
    ).rejects.toBeInstanceOf(MapExportError);
    expect(renderSync).not.toHaveBeenCalled();
  });
});
