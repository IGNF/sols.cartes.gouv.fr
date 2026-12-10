import { useIsModalOpen } from '@codegouvfr/react-dsfr/Modal/useIsModalOpen';
import type OlMap from 'ol/Map';
import type ScaleLine from 'ol/control/ScaleLine';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createPreviewMap } from '../map/exportMap';
import { useMapStore } from '../store/useMapStore';

interface PrintPreview {
  previewMap: OlMap;
  scaleControl: ScaleLine;
}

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

/**
 * Preview map of the print dialog, as in guichet-collaboratif's ExportMapModal: created from the main map
 * (store) when the DSFR modal is disclosed, once the dialog is laid out, and disposed when it is concealed
 * or unmounted. Follows the size of its element (orientation, margins, title band, window) and shows or
 * hides its scale line. Returns the preview map, null while the modal is closed.
 */
export default function usePrintPreview(
  modal: { id: string; isOpenedByDefault: boolean },
  targetRef: RefObject<HTMLElement | null>,
  { showScale, onOpen, onClose, createPreview = createPreviewMap }: UsePrintPreviewOptions,
): OlMap | null {
  const previewRef = useRef<PrintPreview | null>(null);
  const [previewMap, setPreviewMap] = useState<OlMap | null>(null);

  const destroy = useCallback(() => {
    const preview = previewRef.current;
    previewRef.current = null;
    if (preview) {
      preview.previewMap.setTarget(undefined);
      preview.previewMap.dispose();
    }
    setPreviewMap(null);
  }, []);

  useIsModalOpen(modal, {
    onDisclose: () => {
      onOpen?.();
      // After the DSFR script has shown the dialog: the preview element has its size.
      setTimeout(() => {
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

  useEffect(() => {
    const target = targetRef.current;
    if (!previewMap || !target || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => previewMap.updateSize());
    observer.observe(target);
    return () => observer.disconnect();
  }, [previewMap, targetRef]);

  return previewMap;
}
