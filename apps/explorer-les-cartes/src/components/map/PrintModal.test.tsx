import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Collection from 'ol/Collection';
import type ScaleLine from 'ol/control/ScaleLine';
import type BaseLayer from 'ol/layer/Base';
import TileLayer from 'ol/layer/Tile';
import type OlMap from 'ol/Map';
import Observable from 'ol/Observable';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRINT_LABELS } from '../../config/map';
import { MapExportError, type exportPrintMap, type PreviewLayersChange } from '../../map/exportMap';
import { initialMapState, useMapStore } from '../../store/useMapStore';
import PrintModal from './PrintModal';

const DIALOG_ID = 'imprimer-la-carte';

// A short render timeout for the « not loaded in time » case.
vi.mock('../../config/map', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../config/map')>()),
  PRINT_RENDER_TIMEOUT_MS: 50,
}));

/**
 * Preview map stand-in (OpenLayers cannot draw in jsdom): real layer collection and events. Each render
 * request draws a frame (`postrender`) and completes at once (`rendercomplete`), as OpenLayers does once
 * its tiles are loaded, unless `completes` is false (a tile that never answers). `main` is what the main
 * map shows; `change` notifies the hook as the followed main map would.
 */
function fakePreview({
  layers = [new TileLayer()],
  main = 'visible',
  completes = true,
}: {
  layers?: BaseLayer[];
  main?: 'none' | 'hidden' | 'visible';
  completes?: boolean;
} = {}) {
  const controls: unknown[] = [];
  const scaleControl = { name: 'scale' } as unknown as ScaleLine;
  controls.push(scaleControl);
  const collection = new Collection<BaseLayer>(layers);
  const events = new Observable();
  const state = { main, completes };
  const listeners = new Set<(change: PreviewLayersChange) => void>();
  const previewMap = Object.assign(events, {
    getLayers: () => collection,
    render: vi.fn(() => {
      // A tile that never answers: OpenLayers keeps drawing frames later, never completes.
      if (!state.completes) return;
      events.dispatchEvent('postrender');
      events.dispatchEvent('rendercomplete');
    }),
    getControls: () => ({ getArray: () => controls }),
    addControl: vi.fn((control: unknown) => controls.push(control)),
    removeControl: vi.fn((control: unknown) => controls.splice(controls.indexOf(control), 1)),
  }) as unknown as OlMap;
  return {
    previewMap,
    scaleControl,
    controls,
    collection,
    state,
    mainMapLayers: () => state.main,
    onLayersChange: (listener: (change: PreviewLayersChange) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change: (kind: PreviewLayersChange) => listeners.forEach((listener) => listener(kind)),
    dispose: vi.fn(),
  };
}

/** Opens the dialog on a given preview. */
async function openWith(preview: ReturnType<typeof fakePreview>) {
  const createPreview = vi.fn(() => preview);
  render(<PrintModal createPreview={createPreview} runExport={vi.fn()} />);
  const dialog = document.getElementById(DIALOG_ID);
  dialog?.setAttribute('open', '');
  act(() => {
    dialog?.dispatchEvent(new Event('dsfr.disclose'));
  });
  await waitFor(() => expect(createPreview).toHaveBeenCalled());
  return screen.getByRole('button', { name: PRINT_LABELS.validate });
}

type RunExport = typeof exportPrintMap;

/** Renders the dialog and opens it as the DSFR script would (`open` attribute, `dsfr.disclose`). */
async function renderOpen(runExport: RunExport = vi.fn().mockResolvedValue('carte-des-sols.png')) {
  const preview = fakePreview();
  const createPreview = vi.fn(() => preview);
  render(<PrintModal createPreview={createPreview} runExport={runExport} />);
  const dialog = document.getElementById(DIALOG_ID);
  dialog?.setAttribute('open', '');
  act(() => {
    dialog?.dispatchEvent(new Event('dsfr.disclose'));
  });
  await waitFor(() => expect(createPreview).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: PRINT_LABELS.validate })).toBeEnabled(),
  );
  return { preview, createPreview, dialog, runExport };
}

describe('PrintModal', () => {
  beforeEach(() => {
    useMapStore.setState({ ...initialMapState, map: {} as OlMap });
  });
  afterEach(() => {
    useMapStore.setState(initialMapState);
  });

  it('propose les options du guichet avec leurs valeurs par défaut', async () => {
    await renderOpen();
    expect(screen.getByRole('heading', { name: PRINT_LABELS.title })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: PRINT_LABELS.layout })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: PRINT_LABELS.orientation.portrait })).toBeChecked();
    expect(
      screen.getByRole('radio', { name: PRINT_LABELS.orientation.landscape }),
    ).not.toBeChecked();
    const dimensions = screen.getByRole('combobox', { name: PRINT_LABELS.dimensions });
    expect(dimensions).toHaveValue('A4');
    expect(
      Array.from((dimensions as HTMLSelectElement).options).map((option) => option.text),
    ).toEqual([
      'A4 – 210 × 297 mm',
      'A3 – 297 × 420 mm',
      'A2 – 420 × 594 mm',
      'A1 – 594 × 841 mm',
      'A0 – 841 × 1189 mm',
      'A5 – 148 × 210 mm',
      'B4 – 250 × 353 mm',
      'B5 – 176 × 250 mm',
    ]);
    expect(screen.getByRole('combobox', { name: PRINT_LABELS.margin })).toHaveValue('5');
    expect(screen.getByRole('textbox', { name: PRINT_LABELS.titleLabel })).toHaveValue(
      PRINT_LABELS.defaultTitle,
    );
    expect(screen.getByRole('group', { name: PRINT_LABELS.elements })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: PRINT_LABELS.hideTitle })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: PRINT_LABELS.hideScale })).not.toBeChecked();
    const format = screen.getByRole('combobox', { name: PRINT_LABELS.exportFormat });
    expect(format).toHaveValue('PNG');
    expect(Array.from((format as HTMLSelectElement).options).map((option) => option.value)).toEqual(
      ['PNG', 'JPEG', 'PDF'],
    );
    const preview = screen.getByRole('region', { name: PRINT_LABELS.preview });
    expect(preview).toHaveAccessibleDescription(PRINT_LABELS.previewHint);
    expect(preview).toHaveAttribute('tabindex', '0');
  });

  it('crée l’aperçu depuis la carte à l’ouverture et le libère à la fermeture', async () => {
    const { preview, createPreview, dialog } = await renderOpen();
    expect(createPreview).toHaveBeenCalledWith(
      screen.getByRole('region', { name: PRINT_LABELS.preview }),
      useMapStore.getState().map,
    );
    act(() => {
      dialog?.dispatchEvent(new Event('dsfr.conceal'));
    });
    await waitFor(() => expect(preview.dispose).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: PRINT_LABELS.validate })).toBeDisabled();
  });

  it('libère l’aperçu quand la fenêtre est démontée', async () => {
    const { preview } = await renderOpen();
    cleanup();
    expect(preview.dispose).toHaveBeenCalledTimes(1);
  });

  it('désactive l’export tant que l’aperçu n’a rien dessiné, puis suit les couches', async () => {
    // Opened before the main map had its base layer (the GPF capabilities answered late).
    const preview = fakePreview({ layers: [], main: 'none', completes: false });
    const button = await openWith(preview);
    expect(button).toBeDisabled();
    expect(document.querySelector('.print-modal__loading')).toHaveTextContent(
      PRINT_LABELS.previewPhase.loading,
    );
    expect(screen.getByRole('status')).toHaveTextContent(PRINT_LABELS.previewPhase.loading);
    // The base layer arrives (copied from the main map), and the preview draws it.
    preview.state.main = 'visible';
    preview.state.completes = true;
    act(() => {
      preview.collection.push(new TileLayer());
      preview.change('rebuilt');
    });
    expect(button).toBeEnabled();
    expect(document.querySelector('.print-modal__loading')).toBeNull();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    // Updated in place (opacity…): export stays possible.
    act(() => preview.change('updated'));
    expect(button).toBeEnabled();
  });

  it('ignore un rendu terminé pour une image dessinée avant le dernier changement de couches', async () => {
    const preview = fakePreview({ completes: false });
    const button = await openWith(preview);
    // A frame is drawn, the layers are copied again, then OpenLayers reports the earlier frame complete.
    act(() => {
      preview.previewMap.dispatchEvent('postrender');
      preview.change('rebuilt');
      preview.previewMap.dispatchEvent('rendercomplete');
    });
    expect(button).toBeDisabled();
    act(() => {
      preview.previewMap.dispatchEvent('postrender');
      preview.previewMap.dispatchEvent('rendercomplete');
    });
    expect(button).toBeEnabled();
  });

  it('dit qu’aucune couche n’est affichée quand toutes sont masquées, export désactivé', async () => {
    const preview = fakePreview({ main: 'hidden' });
    const button = await openWith(preview);
    await waitFor(() =>
      expect(document.querySelector('.print-modal__loading')).toHaveTextContent(
        PRINT_LABELS.previewPhase.empty,
      ),
    );
    expect(button).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(PRINT_LABELS.previewPhase.empty);
    // A layer shown again on the map: loaded and drawn.
    preview.state.main = 'visible';
    act(() => preview.change('updated'));
    expect(button).toBeEnabled();
  });

  it('sort du chargement après le délai si une tuile ne répond jamais', async () => {
    const preview = fakePreview({ completes: false });
    const button = await openWith(preview);
    expect(screen.getByRole('status')).toHaveTextContent(PRINT_LABELS.previewPhase.loading);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(PRINT_LABELS.previewPhase.timeout),
    );
    expect(document.querySelector('.print-modal__loading')).toHaveTextContent(
      PRINT_LABELS.previewPhase.timeout,
    );
    expect(button).toBeDisabled();
    // The tile finally answers: the preview is drawn and can be exported.
    act(() => {
      preview.previewMap.dispatchEvent('postrender');
      preview.previewMap.dispatchEvent('rendercomplete');
    });
    expect(button).toBeEnabled();
  });

  it('n’affiche pas de message de chargement fenêtre fermée', () => {
    render(<PrintModal createPreview={() => fakePreview()} runExport={vi.fn()} />);
    expect(document.querySelector('.print-modal__loading')).toBeNull();
    expect(document.querySelector('[role="status"]')).toBeEmptyDOMElement();
  });

  it('n’a pas d’aperçu sans carte : le bouton reste désactivé', async () => {
    useMapStore.setState({ ...initialMapState, map: null });
    const createPreview = vi.fn(() => fakePreview());
    render(<PrintModal createPreview={createPreview} runExport={vi.fn()} />);
    act(() => {
      const dialog = document.getElementById(DIALOG_ID);
      dialog?.setAttribute('open', '');
      dialog?.dispatchEvent(new Event('dsfr.disclose'));
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(createPreview).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: PRINT_LABELS.validate })).toBeDisabled();
  });

  it('met à jour l’aperçu : orientation, marge, titre et échelle', async () => {
    const user = userEvent.setup();
    const { preview } = await renderOpen();
    const paper = document.querySelector<HTMLElement>('.print-modal__paper');
    const page = document.querySelector<HTMLElement>('.print-modal__page');
    expect(paper?.style.aspectRatio).toBe('210 / 297');
    expect(page?.style.padding).toBe(`${(5 / 210) * 100}%`);
    expect(document.querySelector('.print-modal__title')).toHaveTextContent(
      PRINT_LABELS.defaultTitle,
    );

    await user.click(screen.getByText(PRINT_LABELS.orientation.landscape));
    expect(screen.getByRole('radio', { name: PRINT_LABELS.orientation.landscape })).toBeChecked();
    expect(paper?.style.aspectRatio).toBe('297 / 210');

    await user.selectOptions(screen.getByRole('combobox', { name: PRINT_LABELS.margin }), '10');
    expect(page?.style.padding).toBe(`${(10 / 297) * 100}%`);

    const title = screen.getByRole('textbox', { name: PRINT_LABELS.titleLabel });
    await user.clear(title);
    await user.type(title, 'Loiret');
    expect(document.querySelector('.print-modal__title')).toHaveTextContent('Loiret');

    await user.click(screen.getByText(PRINT_LABELS.hideTitle));
    expect(title).toBeDisabled();
    expect(document.querySelector('.print-modal__title')).toBeNull();

    expect(preview.controls).toContain(preview.scaleControl);
    await user.click(screen.getByText(PRINT_LABELS.hideScale));
    expect(preview.previewMap.removeControl).toHaveBeenCalledWith(preview.scaleControl);
    expect(preview.controls).not.toContain(preview.scaleControl);
    await user.click(screen.getByText(PRINT_LABELS.hideScale));
    expect(preview.previewMap.addControl).toHaveBeenCalledWith(preview.scaleControl);
  });

  it('exporte avec les options choisies et annonce la réussite, la fenêtre restant ouverte', async () => {
    const user = userEvent.setup();
    let finish: (name: string) => void = () => {};
    const runExport = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const { preview, dialog } = await renderOpen(runExport);
    await user.selectOptions(screen.getByRole('combobox', { name: PRINT_LABELS.dimensions }), 'A3');
    await user.selectOptions(
      screen.getByRole('combobox', { name: PRINT_LABELS.exportFormat }),
      'PDF',
    );
    await user.click(screen.getByText(PRINT_LABELS.hideTitle));
    const button = screen.getByRole('button', { name: PRINT_LABELS.validate });
    await user.click(button);
    expect(runExport).toHaveBeenCalledWith(preview.previewMap, {
      orientation: 'portrait',
      paper: 'A3',
      marginMm: 5,
      title: '',
      showScale: true,
      format: 'PDF',
      fileTitle: PRINT_LABELS.defaultTitle,
    });
    expect(button).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(PRINT_LABELS.busy);
    act(() => finish('carte-des-sols.pdf'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(PRINT_LABELS.success));
    expect(button).toBeEnabled();
    expect(dialog).toHaveAttribute('open');
  });

  it('explique l’échec : message de l’export, sinon le cas des données importées', async () => {
    const user = userEvent.setup();
    const runExport = vi
      .fn<RunExport>()
      .mockRejectedValueOnce(new MapExportError('la carte ne s’est pas affichée à temps.'))
      .mockRejectedValueOnce(new DOMException('Tainted canvases', 'SecurityError'));
    await renderOpen(runExport);
    const button = screen.getByRole('button', { name: PRINT_LABELS.validate });
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      `${PRINT_LABELS.error} : la carte ne s’est pas affichée à temps.`,
    );
    await user.click(button);
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        `${PRINT_LABELS.error} : ${PRINT_LABELS.exportFailed}`,
      ),
    );
  });

  it('efface le résultat précédent à la réouverture', async () => {
    const user = userEvent.setup();
    const { dialog } = await renderOpen();
    await user.click(screen.getByRole('button', { name: PRINT_LABELS.validate }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(PRINT_LABELS.success));
    act(() => {
      dialog?.dispatchEvent(new Event('dsfr.conceal'));
    });
    act(() => {
      dialog?.dispatchEvent(new Event('dsfr.disclose'));
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('ne rapporte pas dans la session suivante un export fini après la fermeture', async () => {
    const user = userEvent.setup();
    let fail: (error: Error) => void = () => {};
    const runExport = vi.fn(
      () =>
        new Promise<string>((_resolve, reject) => {
          fail = reject;
        }),
    );
    const { dialog } = await renderOpen(runExport);
    await user.click(screen.getByRole('button', { name: PRINT_LABELS.validate }));
    act(() => {
      dialog?.dispatchEvent(new Event('dsfr.conceal'));
    });
    act(() => {
      dialog?.dispatchEvent(new Event('dsfr.disclose'));
    });
    await act(async () => {
      fail(new MapExportError('trop tard.'));
      await Promise.resolve();
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('ne crée pas d’aperçu si la fenêtre est démontée avant sa mise en page', async () => {
    const createPreview = vi.fn(() => fakePreview());
    const timers = vi.spyOn(globalThis, 'clearTimeout');
    render(<PrintModal createPreview={createPreview} runExport={vi.fn()} />);
    act(() => {
      document.getElementById(DIALOG_ID)?.dispatchEvent(new Event('dsfr.disclose'));
    });
    cleanup();
    expect(timers).toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(createPreview).not.toHaveBeenCalled();
    timers.mockRestore();
  });
});
