import { useIsModalOpen } from '@codegouvfr/react-dsfr/Modal/useIsModalOpen';
import type OlMap from 'ol/Map';
import { unByKey } from 'ol/Observable';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createPreviewMap, type PrintPreview } from '../map/exportMap';
import { useMapStore } from '../store/useMapStore';

interface UsePrintPreviewOptions {
  /** Whether the preview shows its scale line (« Désactiver l’échelle » unchecked). */
  showScale: boolean;
  /** Called each time the modal opens (the dialog resets its status). */
  onOpen?: () => void;
  /** Called each time the modal is closed, after the preview is disposed. */
  onClose?: () => void;
  /** Preview factory, replaceable in tests (OpenLayers cannot draw in jsdom). */
  createPreview?: (target: HTMLElement, mainMap: OlMap) => PrintPreview;
}

export interface PrintPreviewState {
  /** The preview map, null while the modal is closed. */
  previewMap: OlMap | null;
  /** The preview has drawn at least one layer since its layers last changed: it can be exported. */
  ready: boolean;
  isOpen: boolean;
}

/**
 * Preview map of the print dialog, as in guichet-collaboratif's ExportMapModal: created from the main map
 * (store) when the DSFR modal is disclosed, once the dialog is laid out, and disposed (layers included)
 * when it is concealed or unmounted. Its layers follow the main map's while it is open (createPreviewMap).
 * OpenLayers follows the size of its element by its own ResizeObserver. Shows or hides the scale line.
 */
export default function usePrintPreview(
  modal: { id: string; isOpenedByDefault: boolean },
  targetRef: RefObject<HTMLElement | null>,
  { showScale, onOpen, onClose, createPreview = createPreviewMap }: UsePrintPreviewOptions,
): PrintPreviewState {
  const previewRef = useRef<PrintPreview | null>(null);
  const [previewMap, setPreviewMap] = useState<OlMap | null>(null);
  /** Preview map that has rendered layers (compared with previewMap: a new preview starts not ready). */
  const [renderedMap, setRenderedMap] = useState<OlMap | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const destroy = useCallback(() => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    const preview = previewRef.current;
    previewRef.current = null;
    preview?.dispose();
    setPreviewMap(null);
  }, []);

  const isOpen = useIsModalOpen(modal, {
    onDisclose: () => {
      onOpen?.();
      // After the DSFR script has shown the dialog: the preview element has its size.
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        const target = targetRef.current;
        const mainMap = useMapStore.getState().map;
        if (!target || !mainMap) return;
        destroy();
        const preview = createPreview(target, mainMap);
        previewRef.current = preview;
        setPreviewMap(preview.previewMap);
      }, 0);
    },
    onConceal: () => {
      destroy();
      onClose?.();
    },
  });

  useEffect(() => destroy, [destroy]);

  useEffect(() => {
    const preview = previewRef.current;
    if (!previewMap || !preview) return;
    const controls = previewMap.getControls();
    if (showScale && !controls.getArray().includes(preview.scaleControl)) {
      previewMap.addControl(preview.scaleControl);
    } else if (!showScale) {
      previewMap.removeControl(preview.scaleControl);
    }
  }, [previewMap, showScale]);

  // Ready once a render completes with layers; not ready again while its layers are being replaced.
  useEffect(() => {
    if (!previewMap) return undefined;
    const layers = previewMap.getLayers();
    const keys = [
      layers.on('change:length', () => setRenderedMap(null)),
      previewMap.on('rendercomplete', () =>
        setRenderedMap(layers.getLength() > 0 ? previewMap : null),
      ),
    ];
    // A render may have completed before these listeners: ask for another one.
    previewMap.render();
    return () => unByKey(keys);
  }, [previewMap]);

  return { previewMap, ready: previewMap !== null && renderedMap === previewMap, isOpen };
}
