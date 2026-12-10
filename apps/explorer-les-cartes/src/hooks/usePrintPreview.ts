import { useIsModalOpen } from '@codegouvfr/react-dsfr/Modal/useIsModalOpen';
import type OlMap from 'ol/Map';
import { unByKey } from 'ol/Observable';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { PRINT_RENDER_TIMEOUT_MS, type PrintPreviewPhase } from '../config/map';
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
  phase: PrintPreviewPhase;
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
  /** Phase of a preview map (compared with previewMap: a new preview starts loading). */
  const [status, setStatus] = useState<{ map: OlMap | null; phase: PrintPreviewPhase }>({
    map: null,
    phase: 'loading',
  });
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

  useEffect(() => {
    const preview = previewRef.current;
    if (!previewMap || !preview) return undefined;
    let phase: PrintPreviewPhase = 'loading';
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Layer revision, and the revision of the last frame drawn: OpenLayers fires `rendercomplete` in a
    // timeout after the frame, so a copy made in between must not count as drawn.
    let revision = 0;
    let drawnRevision = -1;
    const enter = (next: PrintPreviewPhase) => {
      phase = next;
      setStatus({ map: previewMap, phase: next });
    };
    const load = () => {
      enter('loading');
      clearTimeout(timer);
      // Never stuck: a tile that never answers keeps OpenLayers from completing its render.
      timer = setTimeout(() => enter('timeout'), PRINT_RENDER_TIMEOUT_MS);
      previewMap.render();
    };
    const evaluate = (change: 'rebuilt' | 'updated') => {
      revision += 1;
      if (preview.mainMapLayers() === 'hidden') {
        clearTimeout(timer);
        enter('empty');
      } else if (change === 'rebuilt' || phase === 'empty') {
        load();
      } else {
        // Updated in place (opacity, visibility…): export stays possible, the next render is awaited.
        previewMap.render();
      }
    };
    const keys = [
      previewMap.on('postrender', () => {
        drawnRevision = revision;
      }),
      previewMap.on('rendercomplete', () => {
        if (drawnRevision !== revision || preview.mainMapLayers() !== 'visible') return;
        clearTimeout(timer);
        enter('ready');
      }),
    ];
    const unsubscribe = preview.onLayersChange(evaluate);
    // The first copy was made before these listeners.
    evaluate('rebuilt');
    return () => {
      unByKey(keys);
      unsubscribe();
      clearTimeout(timer);
    };
  }, [previewMap]);

  const phase = previewMap !== null && status.map === previewMap ? status.phase : 'loading';
  return { previewMap, phase, isOpen };
}
