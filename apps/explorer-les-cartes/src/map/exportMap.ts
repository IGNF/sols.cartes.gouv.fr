import type Collection from 'ol/Collection';
import type { EventsKey } from 'ol/events';
import OlMap from 'ol/Map';
import type { ObjectEvent } from 'ol/Object';
import { unByKey } from 'ol/Observable';
import View from 'ol/View';
import ScaleLine from 'ol/control/ScaleLine';
import type BaseLayer from 'ol/layer/Base';
import LayerGroup from 'ol/layer/Group';
import ImageLayer from 'ol/layer/Image';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import VectorTileLayer from 'ol/layer/VectorTile';
import {
  PRINT_DOWNLOAD_REVOKE_DELAY_MS,
  PRINT_JPEG_QUALITY,
  PRINT_PAPER_SIZES_MM,
  PRINT_RENDER_TIMEOUT_MS,
  PRINT_RESOLUTION_DPI,
  type PrintFormat,
  type PrintOrientation,
  type PrintPaperSize,
} from '../config/map';
import { createMapInteractions } from './interactions';

/**
 * Print export, ported from guichet-collaboratif (`exportMapUtils.ts`): a preview map cloned from the main
 * map, then a page canvas (margins, title band, map, scale bar) saved as PNG, JPEG or PDF (pdf-lib).
 */

/** An export failure whose message is meant for the user (French, starts lower case: shown after a colon). */
export class MapExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MapExportError';
  }
}

/** Class of the preview's scale line (its `-inner` element is read back for the printed scale bar). */
export const PRINT_SCALE_LINE_CLASS = 'print-preview-scale-line';

/**
 * Drawing of the printed page, in millimetres of paper (guichet draws them in screen pixels or in
 * fractions of an A4 width; physical sizes keep them the same on every paper size).
 */
export const PRINT_DRAWING = {
  titleHeightMm: 10,
  titleFontMm: 5,
  titleSeparatorMm: 0.4,
  scaleBarHeightMm: 6,
  scaleBarFontMm: 3.5,
  scaleBarPaddingMm: 1.5,
  scaleBarOffsetXMm: 5,
  scaleBarOffsetYMm: 8,
  scaleBarLineMm: 0.3,
  /** Scale bar width when the preview's one cannot be read (fraction of the map width). */
  scaleBarFallbackWidth: 0.15,
  paperColor: 'rgb(255, 255, 255)',
  titleColor: 'rgb(22, 22, 22)',
  titleSeparatorColor: 'rgb(0, 0, 0)',
  scaleBarBackground: 'rgba(255, 255, 255, 0.85)',
  scaleBarStroke: 'rgb(51, 51, 51)',
  scaleBarText: 'rgb(34, 34, 34)',
} as const;

const MIME_TYPES: Record<PrintFormat, string> = {
  PNG: 'image/png',
  JPEG: 'image/jpeg',
  PDF: 'application/pdf',
};
const FILE_EXTENSIONS: Record<PrintFormat, string> = { PNG: 'png', JPEG: 'jpeg', PDF: 'pdf' };
const MM_PER_INCH = 25.4;
const POINTS_PER_INCH = 72;

/** Paper size in millimetres, width first, for the orientation. */
export function paperSizeMm(
  paper: PrintPaperSize,
  orientation: PrintOrientation,
): [number, number] {
  const [width, height] = PRINT_PAPER_SIZES_MM[paper];
  return orientation === 'landscape' ? [height, width] : [width, height];
}

/** Paper size in output pixels (PRINT_RESOLUTION_DPI times the screen pixel ratio, as guichet). */
export function paperSizePx(
  paper: PrintPaperSize,
  orientation: PrintOrientation,
  pixelRatio: number,
): [number, number] {
  const pxPerMm = (PRINT_RESOLUTION_DPI / MM_PER_INCH) * pixelRatio;
  const [width, height] = paperSizeMm(paper, orientation);
  return [Math.round(width * pxPerMm), Math.round(height * pxPerMm)];
}

/**
 * Renders a map into one canvas, composing the canvas of every layer with its opacity and transform, as
 * the OpenLayers "export map" example does. The canvas is in device pixels (CSS size × `pixelRatio`, the
 * resolution of the layer canvases, whose style transform scales them by 1 / pixelRatio). Rejects when the
 * map has no size or a tile is still loading after `timeoutMs` (the GPF can accept a tile request and
 * never answer).
 */
export function renderMapCanvas(
  map: OlMap,
  timeoutMs = PRINT_RENDER_TIMEOUT_MS,
  pixelRatio = window.devicePixelRatio || 1,
): Promise<HTMLCanvasElement> {
  const pr = pixelRatio;
  const viewport = map.getViewport();
  return new Promise((resolve, reject) => {
    if (!viewport) {
      reject(new MapExportError('la carte n’est pas affichée.'));
      return;
    }
    const timer = setTimeout(() => {
      unByKey(listener);
      reject(new MapExportError('la carte ne s’est pas affichée à temps.'));
    }, timeoutMs);
    const listener = map.once('rendercomplete', () => {
      clearTimeout(timer);
      try {
        const [width, height] = map.getSize() ?? [];
        if (!width || !height) throw new MapExportError('la carte n’a pas de taille.');
        const target = document.createElement('canvas');
        target.width = Math.round(width * pr);
        target.height = Math.round(height * pr);
        const context = target.getContext('2d');
        if (!context) throw new MapExportError('le navigateur ne fournit pas de canvas 2D.');
        viewport
          .querySelectorAll<HTMLCanvasElement>('.ol-layer canvas, canvas.ol-layer')
          .forEach((canvas) => {
            if (canvas.width === 0) return;
            const parent = canvas.parentNode instanceof HTMLElement ? canvas.parentNode : null;
            const opacity = parent?.style.opacity || canvas.style.opacity;
            context.globalAlpha = opacity === '' ? 1 : Number(opacity);
            const matrix = /^matrix\(([^(]*)\)$/
              .exec(canvas.style.transform)?.[1]
              ?.split(',')
              .map(Number);
            if (matrix && matrix.length === 6) {
              const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = matrix;
              context.setTransform(a * pr, b * pr, c * pr, d * pr, e * pr, f * pr);
            } else {
              context.setTransform(pr, 0, 0, pr, 0, 0);
            }
            const background = parent?.style.backgroundColor;
            if (background) {
              context.fillStyle = background;
              context.fillRect(0, 0, target.width, target.height);
            }
            context.drawImage(canvas, 0, 0);
          });
        context.globalAlpha = 1;
        context.setTransform(1, 0, 0, 1, 0, 0);
        resolve(target);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    map.renderSync();
  });
}

/** Same layer (visibility included), same source (tiles are shared with the main map), for the preview. */
function cloneLayer(layer: BaseLayer, registry?: WeakMap<BaseLayer, BaseLayer>): BaseLayer | null {
  const common = {
    visible: layer.getVisible(),
    opacity: layer.getOpacity(),
    zIndex: layer.getZIndex(),
    extent: layer.getExtent(),
    minZoom: layer.getMinZoom(),
    maxZoom: layer.getMaxZoom(),
    minResolution: layer.getMinResolution(),
    maxResolution: layer.getMaxResolution(),
  };
  let clone: BaseLayer | null = null;
  if (layer instanceof LayerGroup) {
    clone = new LayerGroup({
      ...common,
      layers: cloneLayers(layer.getLayers().getArray(), registry),
    });
  } else if (layer instanceof TileLayer) {
    clone = new TileLayer({ ...common, source: layer.getSource() });
  } else if (layer instanceof VectorTileLayer) {
    clone = new VectorTileLayer({
      ...common,
      source: layer.getSource() ?? undefined,
      style: layer.getStyle(),
    });
  } else if (layer instanceof VectorLayer) {
    clone = new VectorLayer({ ...common, source: layer.getSource(), style: layer.getStyle() });
  } else if (layer instanceof ImageLayer) {
    clone = new ImageLayer({ ...common, source: layer.getSource() });
  }
  if (clone) registry?.set(layer, clone);
  return clone;
}

/**
 * Copies of the layers (groups included, hidden ones too: their visibility is copied and followed), in the
 * same order; unknown layer types are left out. `registry` records the copy of each original layer.
 */
export function cloneLayers(
  layers: BaseLayer[],
  registry?: WeakMap<BaseLayer, BaseLayer>,
): BaseLayer[] {
  return layers
    .map((layer) => cloneLayer(layer, registry))
    .filter((layer): layer is BaseLayer => layer !== null);
}

/** Every layer of a list, the layers of groups included (children before their group). */
function flattenLayers(layers: BaseLayer[]): BaseLayer[] {
  return layers.flatMap((layer) =>
    layer instanceof LayerGroup ? [...flattenLayers(layer.getLayers().getArray()), layer] : [layer],
  );
}

/**
 * Disposes layers, groups included: `Map.dispose()` leaves the layers alive, and each clone listens to the
 * main map's shared source until `Layer.dispose()` (which only detaches the clone: `setSource(null)` on the
 * clone, the source and the main map's layers are untouched).
 */
function disposeLayers(layers: BaseLayer[]): void {
  flattenLayers(layers).forEach((layer) => layer.dispose());
}

/**
 * What a map shows: `none` (no layer at all, e.g. the base layer not added yet), `hidden` (layers, none
 * visible: each one or one of its groups hidden), `visible` (at least one visible layer).
 */
export function layersShown(map: OlMap): 'none' | 'hidden' | 'visible' {
  // One entry per layer (not group): shown if it and every group above it are visible.
  const shown = (layers: BaseLayer[], parentShown: boolean): boolean[] =>
    layers.flatMap((layer) =>
      layer instanceof LayerGroup
        ? shown(layer.getLayers().getArray(), parentShown && layer.getVisible())
        : [parentShown && layer.getVisible()],
    );
  const states = shown(map.getLayers().getArray(), true);
  if (states.length === 0) return 'none';
  return states.some(Boolean) ? 'visible' : 'hidden';
}

/** Copied again (structure): a layer or group added or removed, a source or a group's layer list replaced. */
const REBUILD_PROPERTIES = new Set(['source', 'layers']);
/** Updated on the copy in place (`ol/layer/Property`): no new layer, no tile fetched again. */
const IN_PLACE_PROPERTIES = new Set([
  'opacity',
  'visible',
  'extent',
  'zIndex',
  'maxResolution',
  'minResolution',
  'maxZoom',
  'minZoom',
]);

/** How the preview's layers changed: copied again, or a copy updated in place. */
export type PreviewLayersChange = 'rebuilt' | 'updated';

/**
 * Keeps the preview's layers a copy of the main map's while the dialog is open. The dialog can open before
 * the base layer is on the main map (the GPF capabilities can answer late): a copy taken once at opening
 * then stayed empty. Layers added or removed (groups included), a source, a group's layer list or the
 * map's layer group replaced: everything is copied again (replaced copies disposed). Visibility, opacity,
 * zIndex, extent and resolution limits: the matching copy is updated in place. `onChange` follows each
 * change. Returns the function that stops following.
 */
export function followMainMapLayers(
  previewMap: OlMap,
  mainMap: OlMap,
  onChange: (change: PreviewLayersChange) => void = () => {},
): () => void {
  let keys: EventsKey[] = [];
  let copies = new WeakMap<BaseLayer, BaseLayer>();
  const watch = (collection: Collection<BaseLayer>) => {
    keys.push(collection.on('add', sync), collection.on('remove', sync));
    collection.forEach((layer) => {
      keys.push(
        layer.on('propertychange', (event: ObjectEvent) => {
          if (REBUILD_PROPERTIES.has(event.key)) {
            sync();
          } else if (IN_PLACE_PROPERTIES.has(event.key)) {
            const copy = copies.get(layer);
            if (!copy) return;
            copy.set(event.key, layer.get(event.key));
            onChange('updated');
          }
        }),
      );
      if (layer instanceof LayerGroup) watch(layer.getLayers());
    });
  };
  function sync() {
    unByKey(keys);
    keys = [mainMap.on('change:layergroup', sync)];
    copies = new WeakMap();
    const layers = previewMap.getLayers();
    const previous = layers.getArray().slice();
    layers.clear();
    layers.extend(cloneLayers(mainMap.getLayers().getArray(), copies));
    disposeLayers(previous);
    watch(mainMap.getLayers());
    onChange('rebuilt');
  }
  sync();
  return () => {
    unByKey(keys);
    keys = [];
  };
}

/** Preview map of the print dialog, and how to follow and release it. */
export interface PrintPreview {
  previewMap: OlMap;
  scaleControl: ScaleLine;
  /** What the main map shows (layersShown): tells a preview still loading from one with nothing to draw. */
  mainMapLayers: () => 'none' | 'hidden' | 'visible';
  /** Calls `listener` after each change of the preview's layers; returns the unsubscribe function. */
  onLayersChange: (listener: (change: PreviewLayersChange) => void) => () => void;
  /** Stops following the main map, then disposes the preview map and its layers. */
  dispose: () => void;
}

/**
 * Preview map of the print dialog: the main map's layers (followed while it is open) and view (centre, zoom,
 * rotation), a metric scale line and no other control. It can be panned and zoomed (mouse, and keyboard
 * once focused) to frame the printed map, with the same interactions as the main map.
 */
export function createPreviewMap(target: HTMLElement, mainMap: OlMap): PrintPreview {
  const view = mainMap.getView();
  const scaleControl = new ScaleLine({ units: 'metric', className: PRINT_SCALE_LINE_CLASS });
  const previewMap = new OlMap({
    target,
    layers: [],
    controls: [scaleControl],
    interactions: createMapInteractions(target),
    view: new View({
      projection: view.getProjection(),
      center: view.getCenter(),
      zoom: view.getZoom(),
      rotation: view.getRotation(),
      minZoom: view.getMinZoom(),
      maxZoom: view.getMaxZoom(),
    }),
  });
  const listeners = new Set<(change: PreviewLayersChange) => void>();
  const stopFollowing = followMainMapLayers(previewMap, mainMap, (change) =>
    listeners.forEach((listener) => listener(change)),
  );
  return {
    previewMap,
    scaleControl,
    mainMapLayers: () => layersShown(mainMap),
    onLayersChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose: () => {
      listeners.clear();
      stopFollowing();
      disposePreviewMap(previewMap);
    },
  };
}

/** Disposes a preview map and its cloned layers (disposeLayers). */
export function disposePreviewMap(map: OlMap): void {
  const layers = map.getLayers().getArray().slice();
  map.setTarget(undefined);
  disposeLayers(layers);
  map.dispose();
}

/** Scale shown on the preview: its text and its width as a fraction of the map width. */
export interface PrintScaleBar {
  text: string;
  widthRatio: number;
}

/** Reads the preview's scale line (null when it is hidden or not drawn yet). */
export function readScaleBar(map: OlMap): PrintScaleBar | null {
  const inner = map
    .getTargetElement()
    ?.querySelector<HTMLElement>(`.${PRINT_SCALE_LINE_CLASS}-inner`);
  const mapWidth = map.getSize()?.[0];
  if (!inner || !mapWidth) return null;
  const width = Number.parseFloat(inner.style.width);
  return {
    text: inner.textContent ?? '',
    widthRatio: width > 0 ? width / mapWidth : PRINT_DRAWING.scaleBarFallbackWidth,
  };
}

/** What goes on the printed page besides the map. */
export interface PrintLayout {
  orientation: PrintOrientation;
  paper: PrintPaperSize;
  marginMm: number;
  /** Title band text; empty: no title band. */
  title: string;
  /** Scale bar to draw; null: none. */
  scaleBar: PrintScaleBar | null;
}

/** Map area of the page, in output pixels, below the title band and inside the margins. */
export function mapArea(
  layout: Omit<PrintLayout, 'scaleBar'>,
  pixelRatio: number,
): { pxPerMm: number; paper: [number, number]; x: number; y: number; w: number; h: number } {
  const paper = paperSizePx(layout.paper, layout.orientation, pixelRatio);
  const pxPerMm = paper[0] / paperSizeMm(layout.paper, layout.orientation)[0];
  const margin = Math.round(layout.marginMm * pxPerMm);
  const title = layout.title.trim() ? Math.round(PRINT_DRAWING.titleHeightMm * pxPerMm) : 0;
  return {
    pxPerMm,
    paper,
    x: margin,
    y: margin + title,
    w: paper[0] - margin * 2,
    h: paper[1] - margin * 2 - title,
  };
}

function drawTitle(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  w: number,
  pxPerMm: number,
): void {
  const h = Math.round(PRINT_DRAWING.titleHeightMm * pxPerMm);
  context.fillStyle = PRINT_DRAWING.titleColor;
  context.font = `bold ${PRINT_DRAWING.titleFontMm * pxPerMm}px Marianne, Arial, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, x + w / 2, y + h / 2, w);
  const separator = Math.max(1, Math.round(PRINT_DRAWING.titleSeparatorMm * pxPerMm));
  context.fillStyle = PRINT_DRAWING.titleSeparatorColor;
  context.fillRect(x, y + h - separator, w, separator);
}

function drawScaleBar(
  context: CanvasRenderingContext2D,
  { text, widthRatio }: PrintScaleBar,
  area: { x: number; y: number; w: number; h: number },
  pxPerMm: number,
): void {
  const mm = (value: number) => value * pxPerMm;
  const w = area.w * widthRatio;
  const h = mm(PRINT_DRAWING.scaleBarHeightMm);
  const pad = mm(PRINT_DRAWING.scaleBarPaddingMm);
  const x = area.x + mm(PRINT_DRAWING.scaleBarOffsetXMm);
  const y = area.y + area.h - h - mm(PRINT_DRAWING.scaleBarOffsetYMm);
  context.fillStyle = PRINT_DRAWING.scaleBarBackground;
  context.fillRect(x - pad, y - pad, w + pad * 2, h + pad * 2);
  context.strokeStyle = PRINT_DRAWING.scaleBarStroke;
  context.lineWidth = mm(PRINT_DRAWING.scaleBarLineMm);
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(x, y + h);
  context.lineTo(x + w, y + h);
  context.lineTo(x + w, y);
  context.stroke();
  context.fillStyle = PRINT_DRAWING.scaleBarText;
  context.font = `bold ${mm(PRINT_DRAWING.scaleBarFontMm)}px Arial, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, x + w / 2, y + h / 2);
}

/** The printed page: white paper, title band, the map stretched to its area, scale bar. */
export function composePrintCanvas(
  mapCanvas: HTMLCanvasElement,
  layout: PrintLayout,
  pixelRatio: number,
): HTMLCanvasElement {
  const area = mapArea(layout, pixelRatio);
  const page = document.createElement('canvas');
  [page.width, page.height] = area.paper;
  const context = page.getContext('2d');
  if (!context) throw new MapExportError('le navigateur ne fournit pas de canvas 2D.');
  context.fillStyle = PRINT_DRAWING.paperColor;
  context.fillRect(0, 0, page.width, page.height);
  const title = layout.title.trim();
  if (title) {
    const margin = area.x;
    drawTitle(context, title, margin, margin, area.w, area.pxPerMm);
  }
  context.drawImage(mapCanvas, area.x, area.y, area.w, area.h);
  if (layout.scaleBar) drawScaleBar(context, layout.scaleBar, area, area.pxPerMm);
  return page;
}

/** Encodes a canvas; throws (SecurityError) when a tile without CORS tainted it. */
export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new MapExportError('l’image n’a pas pu être encodée.')),
      type,
      quality,
    );
  });
}

/** One-page PDF of the paper size, the page drawn as a JPEG over the whole page (guichet). */
export async function pageToPdf(
  page: HTMLCanvasElement,
  paper: PrintPaperSize,
  orientation: PrintOrientation,
): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const toPoints = (mm: number) => (mm / MM_PER_INCH) * POINTS_PER_INCH;
  const [width, height] = paperSizeMm(paper, orientation);
  const pdf = await PDFDocument.create();
  const pdfPage = pdf.addPage([toPoints(width), toPoints(height)]);
  const jpeg = await canvasToBlob(page, MIME_TYPES.JPEG, PRINT_JPEG_QUALITY);
  const image = await pdf.embedJpg(new Uint8Array(await jpeg.arrayBuffer()));
  pdfPage.drawImage(image, { x: 0, y: 0, width: pdfPage.getWidth(), height: pdfPage.getHeight() });
  const bytes = await pdf.save();
  return new Blob([new Uint8Array(bytes)], { type: MIME_TYPES.PDF });
}

/** Triggers the download of a blob under the given file name. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Revoked later: revoking at once can cancel a large download that has not started reading it yet.
  setTimeout(() => URL.revokeObjectURL(url), PRINT_DOWNLOAD_REVOKE_DELAY_MS);
}

/** File-name-safe version of a title ("Carte des sols" → "carte-des-sols"). */
export function fileSlug(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'carte';
}

/** Name of the downloaded file for a title and a format ("carte-des-sols.pdf"). */
export function exportFileName(title: string, format: PrintFormat): string {
  return `${fileSlug(title)}.${FILE_EXTENSIONS[format]}`;
}

export interface PrintExportOptions extends Omit<PrintLayout, 'scaleBar'> {
  format: PrintFormat;
  showScale: boolean;
  /** Name of the file (the title even when the title band is off, as in guichet). */
  fileTitle: string;
}

/**
 * Renders the preview map, lays the page out and downloads it in the chosen format. Resolves with the file
 * name. A canvas tainted by a tile served without CORS makes the encoding throw (SecurityError).
 */
export async function exportPrintMap(
  previewMap: OlMap,
  { format, showScale, fileTitle, ...layout }: PrintExportOptions,
  pixelRatio = window.devicePixelRatio || 1,
): Promise<string> {
  // Never a blank page: no visible layer (none yet, or all hidden).
  if (layersShown(previewMap) !== 'visible') {
    throw new MapExportError('la carte n’a encore aucune couche affichée.');
  }
  const mapCanvas = await renderMapCanvas(previewMap, PRINT_RENDER_TIMEOUT_MS, pixelRatio);
  const scaleBar = showScale ? readScaleBar(previewMap) : null;
  const page = composePrintCanvas(mapCanvas, { ...layout, scaleBar }, pixelRatio);
  const blob =
    format === 'PDF'
      ? await pageToPdf(page, layout.paper, layout.orientation)
      : await canvasToBlob(
          page,
          MIME_TYPES[format],
          format === 'JPEG' ? PRINT_JPEG_QUALITY : undefined,
        );
  const fileName = exportFileName(fileTitle, format);
  downloadBlob(blob, fileName);
  return fileName;
}
