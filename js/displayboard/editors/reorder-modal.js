// js/displayboard/editors/reorder-modal.js
import { apiFetch } from '../../api.js';
import { setupDragAndDrop } from '../../utils/dragDrop.js';
import { escapeHtml } from '../../utils/sanitize.js';
import { openModal, closeModal, bindModalBackdropClose } from '../../utils/modal.js';

const TYPE_ICON_MAP = {
    image: 'image',
    text: 'article',
    awards: 'military_tech',
    qr: 'qr_code',
    map: 'map',
    org_chart: 'account_tree',
    flights: 'groups'
};

/**
 * Creates the slide reorder dialog controller driving #reorder-modal.
 *
 * @param {Object} deps
 * @param {() => Array<Object>} deps.getSlides Returns current slides in the active set.
 * @param {() => Promise<void>} deps.onSaved Called after successfully persisting the new slide order.
 */
export function createReorderModal({ getSlides, onSaved }) {
    const reorderModal = document.getElementById('reorder-modal');
    const btnCancel = document.getElementById('btn-cancel-reorder');
    const btnSave = document.getElementById('btn-save-reorder');

    function close() {
        closeModal(reorderModal);
    }

    function open() {
        if (!reorderModal) return;
        const list = document.getElementById('reorder-list');
        if (!list) return;

        const slides = getSlides();
        list.innerHTML = slides.map((s) => {
            const title = JSON.parse(s.content || '{}').title || 'Untitled Slide';
            const typeIcon = TYPE_ICON_MAP[s.type] || 'feed';
            return `
                <div class="set-item reorder-item reorder-item-flex-start" draggable="true" data-id="${escapeHtml(s.id)}">
                    <span class="material-symbols-outlined drag-handle mr-sm">drag_indicator</span>
                    <span class="material-symbols-outlined mr-sm icon-muted" title="${escapeHtml(s.type)}">${escapeHtml(typeIcon)}</span>
                    <span>${escapeHtml(title)}</span>
                </div>`;
        }).join('');

        setupDragAndDrop(list, () => {});
        bindModalBackdropClose(reorderModal);
        openModal(reorderModal);
    }

    btnCancel?.addEventListener('click', close);

    btnSave?.addEventListener('click', async () => {
        const list = document.getElementById('reorder-list');
        if (!list) return;
        const ids = Array.from(list.children).map((el) => el.getAttribute('data-id'));
        await apiFetch('api/slides.php?action=reorder_slides', 'POST', { ordered_ids: ids });
        close();
        if (typeof onSaved === 'function') {
            await onSaved();
        }
    });

    return { open, close };
}
