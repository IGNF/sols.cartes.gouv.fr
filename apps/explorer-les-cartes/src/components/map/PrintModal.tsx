import { fr } from '@codegouvfr/react-dsfr';
import { Alert } from '@codegouvfr/react-dsfr/Alert';
import { Checkbox } from '@codegouvfr/react-dsfr/Checkbox';
import { Input } from '@codegouvfr/react-dsfr/Input';
import { SegmentedControl } from '@codegouvfr/react-dsfr/SegmentedControl';
import { Select } from '@codegouvfr/react-dsfr/Select';
import { useCallback, useId, useRef, useState, type CSSProperties } from 'react';
import {
  PRINT_DEFAULTS,
  PRINT_FORMATS,
  PRINT_LABELS,
  PRINT_MARGINS_MM,
  PRINT_PAPER_SIZES_MM,
  type PrintFormat,
  type PrintMargin,
  type PrintOrientation,
  type PrintPaperSize,
} from '../../config/map';
import usePrintPreview from '../../hooks/usePrintPreview';
import {
  createPreviewMap,
  exportPrintMap,
  MapExportError,
  paperSizeMm,
  PRINT_DRAWING,
} from '../../map/exportMap';
import { printModal, restorePrintModalFocus } from './printModal';
import './PrintModal.css';

const PAPER_SIZES = Object.keys(PRINT_PAPER_SIZES_MM) as PrintPaperSize[];

type ExportStatus =
  { kind: 'idle' } | { kind: 'busy' } | { kind: 'success' } | { kind: 'error'; detail: string };

interface PrintModalProps {
  /** Preview factory, replaceable in tests (OpenLayers cannot draw in jsdom). */
  createPreview?: typeof createPreviewMap;
  /** Page renderer and download, replaceable in tests (no canvas in jsdom). */
  runExport?: typeof exportPrintMap;
}

/**
 * « Imprimer une carte » dialog, the same as guichet-collaboratif's ExportMapModal: layout (portrait or
 * landscape), paper size, margin, title (or none), scale (or none) and format (PNG, JPEG, PDF) on the left;
 * on the right, a preview of the page whose map can be panned and zoomed to frame the printed map. The
 * confirm button downloads the page; the dialog stays open and reports the result.
 */
export default function PrintModal({
  createPreview = createPreviewMap,
  runExport = exportPrintMap,
}: PrintModalProps) {
  const [orientation, setOrientation] = useState<PrintOrientation>(PRINT_DEFAULTS.orientation);
  const [paper, setPaper] = useState<PrintPaperSize>(PRINT_DEFAULTS.paper);
  const [marginMm, setMarginMm] = useState<PrintMargin>(PRINT_DEFAULTS.marginMm);
  const [title, setTitle] = useState<string>(PRINT_LABELS.defaultTitle);
  const [showTitle, setShowTitle] = useState(true);
  const [showScale, setShowScale] = useState(true);
  const [format, setFormat] = useState<PrintFormat>(PRINT_DEFAULTS.format);
  const [status, setStatus] = useState<ExportStatus>({ kind: 'idle' });
  const previewRef = useRef<HTMLDivElement>(null);
  const hintId = useId();

  /** Opening session of the dialog: an export still running when it closes reports nothing afterwards. */
  const sessionRef = useRef(0);
  const handleOpen = useCallback(() => {
    sessionRef.current += 1;
    setStatus({ kind: 'idle' });
  }, []);
  const handleClose = useCallback(() => {
    sessionRef.current += 1;
    setStatus({ kind: 'idle' });
    restorePrintModalFocus();
  }, []);
  const { previewMap, phase, isOpen } = usePrintPreview(printModal, previewRef, {
    showScale,
    onOpen: handleOpen,
    onClose: handleClose,
    createPreview,
  });

  const busy = status.kind === 'busy';
  const ready = phase === 'ready';
  /** Why the preview cannot be exported yet, shown on the paper and announced (only while open). */
  const previewMessage = isOpen && !ready ? PRINT_LABELS.previewPhase[phase] : '';
  const printedTitle = showTitle ? title.trim() : '';
  const [paperWidthMm, paperHeightMm] = paperSizeMm(paper, orientation);
  const paperStyle = {
    aspectRatio: `${paperWidthMm} / ${paperHeightMm}`,
    '--print-paper-ratio': paperWidthMm / paperHeightMm,
    '--print-paper-width-mm': paperWidthMm,
    '--print-title-height-mm': PRINT_DRAWING.titleHeightMm,
    '--print-title-font-mm': PRINT_DRAWING.titleFontMm,
  } as CSSProperties;
  // Percentage padding is relative to the paper width: the preview margin is the printed one.
  const pageStyle: CSSProperties = { padding: `${(marginMm / paperWidthMm) * 100}%` };

  const orientationSegment = (value: PrintOrientation) => ({
    label: PRINT_LABELS.orientation[value],
    nativeInputProps: {
      value,
      checked: orientation === value,
      onChange: () => setOrientation(value),
    },
  });

  const handleExport = () => {
    if (!previewMap || !ready || busy) return;
    const session = sessionRef.current;
    const report = (next: ExportStatus) => {
      if (session === sessionRef.current) setStatus(next);
    };
    setStatus({ kind: 'busy' });
    runExport(previewMap, {
      orientation,
      paper,
      marginMm,
      title: printedTitle,
      showScale,
      format,
      fileTitle: title,
    }).then(
      () => report({ kind: 'success' }),
      (error: unknown) =>
        report({
          kind: 'error',
          detail: error instanceof MapExportError ? error.message : PRINT_LABELS.exportFailed,
        }),
    );
  };

  return (
    <printModal.Component
      title={PRINT_LABELS.title}
      size="large"
      className="print-modal"
      buttons={[
        {
          children: PRINT_LABELS.validate,
          doClosesModal: false,
          // No blank page: disabled until the preview has drawn the map's layers.
          disabled: busy || !ready,
          onClick: handleExport,
        },
      ]}
    >
      {/* Above the two columns: visible without scrolling the form. */}
      <div role="status" className="print-modal__status">
        {busy && <p className={fr.cx('fr-sr-only')}>{PRINT_LABELS.busy}</p>}
        {previewMessage && <p className={fr.cx('fr-sr-only')}>{previewMessage}</p>}
        {status.kind === 'success' && (
          <Alert
            className="print-modal__alert"
            severity="success"
            small
            role={undefined}
            description={PRINT_LABELS.success}
          />
        )}
      </div>
      {status.kind === 'error' && (
        <Alert
          className="print-modal__alert"
          severity="error"
          small
          description={`${PRINT_LABELS.error} : ${status.detail}`}
        />
      )}
      <div className="print-modal__body">
        <div className="print-modal__form">
          <SegmentedControl
            small
            legend={PRINT_LABELS.layout}
            segments={[orientationSegment('portrait'), orientationSegment('landscape')]}
          />
          <Select
            label={PRINT_LABELS.dimensions}
            nativeSelectProps={{
              value: paper,
              onChange: (event) => setPaper(event.target.value as PrintPaperSize),
            }}
          >
            {PAPER_SIZES.map((size) => (
              <option key={size} value={size}>
                {PRINT_LABELS.paperOption(
                  size,
                  PRINT_PAPER_SIZES_MM[size][0],
                  PRINT_PAPER_SIZES_MM[size][1],
                )}
              </option>
            ))}
          </Select>
          <Select
            label={PRINT_LABELS.margin}
            nativeSelectProps={{
              value: String(marginMm),
              onChange: (event) => setMarginMm(Number(event.target.value) as PrintMargin),
            }}
          >
            {PRINT_MARGINS_MM.map((value) => (
              <option key={value} value={value}>
                {PRINT_LABELS.marginOption[value]}
              </option>
            ))}
          </Select>
          <Input
            label={PRINT_LABELS.titleLabel}
            disabled={!showTitle}
            nativeInputProps={{ value: title, onChange: (event) => setTitle(event.target.value) }}
          />
          <Checkbox
            small
            legend={PRINT_LABELS.elements}
            classes={{ legend: fr.cx('fr-sr-only') }}
            options={[
              {
                label: PRINT_LABELS.hideTitle,
                nativeInputProps: {
                  checked: !showTitle,
                  onChange: () => setShowTitle((value) => !value),
                },
              },
              {
                label: PRINT_LABELS.hideScale,
                nativeInputProps: {
                  checked: !showScale,
                  onChange: () => setShowScale((value) => !value),
                },
              },
            ]}
          />
          <Select
            label={PRINT_LABELS.exportFormat}
            nativeSelectProps={{
              value: format,
              onChange: (event) => setFormat(event.target.value as PrintFormat),
            }}
          >
            {PRINT_FORMATS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
        </div>
        <div className="print-modal__preview">
          <div className="print-modal__paper" style={paperStyle}>
            {previewMessage && (
              <p
                className={`${fr.cx('fr-text--sm', 'fr-mb-0')} print-modal__loading`}
                aria-hidden="true"
              >
                {previewMessage}
              </p>
            )}
            <div className="print-modal__page" style={pageStyle}>
              {printedTitle && (
                <div className="print-modal__title" aria-hidden="true">
                  {printedTitle}
                </div>
              )}
              <div
                ref={previewRef}
                className="print-modal__map"
                role="region"
                aria-label={PRINT_LABELS.preview}
                aria-describedby={hintId}
                tabIndex={0}
              />
            </div>
          </div>
          <p id={hintId} className={fr.cx('fr-sr-only')}>
            {PRINT_LABELS.previewHint}
          </p>
        </div>
      </div>
    </printModal.Component>
  );
}
