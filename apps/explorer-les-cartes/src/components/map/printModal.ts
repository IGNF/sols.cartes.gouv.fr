import { createModal } from '@codegouvfr/react-dsfr/Modal';

/** The « Imprimer une carte » DSFR modal (rendered by PrintModal, opened from the map print button). */
export const printModal = createModal({ id: 'imprimer-la-carte', isOpenedByDefault: false });

/** Element that had the focus when the modal was opened (the map print button). */
let opener: HTMLElement | null = null;

/** Opens the print dialog (src/map/printControl.ts), remembering the element that opened it. */
export function openPrintModal(): void {
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  printModal.open();
}

/**
 * Gives the focus back to the element that opened the dialog, once it is closed (RGAA 7.1). The DSFR
 * script returns it to the button that disclosed the modal, here react-dsfr's hidden control button, so
 * the focus fell on the page body. Leaves a focus that went elsewhere (outside the dialog) alone.
 */
export function restorePrintModalFocus(): void {
  const active = document.activeElement;
  const dialog = document.getElementById(printModal.id);
  const lost = !active || active === document.body || (dialog?.contains(active) ?? false);
  if (opener?.isConnected && lost) opener.focus();
  opener = null;
}
