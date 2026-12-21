// js/utils/modal.js

/**
 * Opens a modal <dialog> element using the native showModal() API when supported,
 * with a fallback for environments (such as JSDOM) that lack HTMLDialogElement.showModal.
 *
 * @param {HTMLDialogElement|HTMLElement|null} dialogEl Target dialog element.
 */
export function openModal(dialogEl) {
    if (!dialogEl) return;
    if (typeof dialogEl.showModal === 'function') {
        if (!dialogEl.open) {
            dialogEl.showModal();
        }
    } else {
        dialogEl.setAttribute('open', '');
        dialogEl.classList.remove('hidden');
    }
}

/**
 * Closes a modal <dialog> element using the native close() API when supported,
 * with a fallback for environments that lack HTMLDialogElement.close.
 *
 * @param {HTMLDialogElement|HTMLElement|null} dialogEl Target dialog element.
 */
export function closeModal(dialogEl) {
    if (!dialogEl) return;
    if (typeof dialogEl.close === 'function') {
        if (dialogEl.open) {
            dialogEl.close();
        }
    } else {
        dialogEl.removeAttribute('open');
        dialogEl.classList.add('hidden');
    }
}

/**
 * Reports whether a modal <dialog> element is currently open.
 *
 * @param {HTMLDialogElement|HTMLElement|null} dialogEl Target dialog element.
 * @returns {boolean} True when open.
 */
export function isModalOpen(dialogEl) {
    if (!dialogEl) return false;
    if (typeof dialogEl.open === 'boolean') {
        return dialogEl.open;
    }
    return dialogEl.hasAttribute('open') && !dialogEl.classList.contains('hidden');
}

/**
 * Wires backdrop click-to-close on a native <dialog> element.
 * Only triggers when the click lands directly on the dialog backdrop itself.
 *
 * @param {HTMLDialogElement|HTMLElement|null} dialogEl Target dialog element.
 * @param {Function} [onClose] Optional callback invoked after closing.
 */
export function bindModalBackdropClose(dialogEl, onClose = null) {
    if (!dialogEl || dialogEl.dataset.backdropCloseBound === 'true') return;
    dialogEl.dataset.backdropCloseBound = 'true';
    dialogEl.addEventListener('click', (e) => {
        if (e.target === dialogEl) {
            closeModal(dialogEl);
            if (typeof onClose === 'function') {
                onClose();
            }
        }
    });
}
