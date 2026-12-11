import { afterEach, describe, expect, it, vi } from 'vitest';
import { openPrintModal, printModal, restorePrintModalFocus } from './printModal';

describe('printModal', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('ouvre la fenêtre et rend ensuite le focus au bouton qui l’a ouverte', () => {
    const open = vi.spyOn(printModal, 'open').mockImplementation(() => {});
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    openPrintModal();
    expect(open).toHaveBeenCalledTimes(1);
    button.blur();
    restorePrintModalFocus();
    expect(button).toHaveFocus();
  });

  it('reprend le focus resté dans la fenêtre fermée', () => {
    vi.spyOn(printModal, 'open').mockImplementation(() => {});
    const button = document.createElement('button');
    const dialog = document.createElement('dialog');
    dialog.id = printModal.id;
    const inside = document.createElement('button');
    dialog.append(inside);
    document.body.append(button, dialog);
    button.focus();
    openPrintModal();
    inside.focus();
    restorePrintModalFocus();
    expect(button).toHaveFocus();
  });

  it('laisse le focus parti ailleurs, et oublie le bouton après usage', () => {
    vi.spyOn(printModal, 'open').mockImplementation(() => {});
    const button = document.createElement('button');
    const other = document.createElement('input');
    document.body.append(button, other);
    button.focus();
    openPrintModal();
    other.focus();
    restorePrintModalFocus();
    expect(other).toHaveFocus();
    other.blur();
    restorePrintModalFocus();
    expect(document.body).toHaveFocus();
  });
});
