// js/admin/slides-admin.js
import { apiFetch } from '../api.js';
import { Toast } from '../components/Toast.js';
import { setupDragAndDrop } from '../utils/dragDrop.js';
import { escapeHtml } from '../utils/sanitize.js';
import { openModal, closeModal, bindModalBackdropClose } from '../utils/modal.js';

/**
 * Initializes the Slide Sets admin tab (list, create, active toggle, icon picker, reorder modal).
 */
export function initSlidesAdmin() {
    const setsList = document.getElementById('sets-list');
    const createSetForm = document.getElementById('create-set-form');
    const reorderSetsModal = document.getElementById('reorder-sets-modal');
    const reorderSetsList = document.getElementById('reorder-sets-list');
    let reorderSetsIds = [];

    async function loadSets() {
        if (!setsList) return;
        try {
            const data = await apiFetch('api/slides.php?action=list_sets');
            setsList.innerHTML = '';
            if (data && data.sets) {
                data.sets.forEach((set) => {
                    const div = document.createElement('div');
                    div.className = 'set-item';
                    div.innerHTML = `
                        <span><span class="material-symbols-outlined list-icon">${escapeHtml(set.icon || 'folder')}</span><strong>${escapeHtml(set.name)}</strong> ${set.is_active ? '(ACTIVE)' : ''}</span>
                        <button class="btn" data-action="setActive" data-id="${escapeHtml(set.id)}" title="Set Active"><span class="material-symbols-outlined">check_circle</span></button>
                    `;
                    setsList.appendChild(div);
                });
            }
        } catch (e) {
            console.error('Failed to load sets', e);
        }
    }

    setsList?.addEventListener('click', async (e) => {
        const target = e.target.closest('[data-action]');
        if (target && target.getAttribute('data-action') === 'setActive') {
            await apiFetch('api/slides.php?action=set_active', 'POST', { set_id: target.getAttribute('data-id') });
            loadSets();
        }
    });

    document.querySelectorAll('.icon-radio').forEach((radio) => {
        radio.addEventListener('change', (e) => {
            const display = document.getElementById('selected-icon-display');
            if (display) display.textContent = e.target.value;
            const popover = document.getElementById('icon-picker');
            if (popover?.hidePopover) popover.hidePopover();
        });
    });

    createSetForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('new-set-name').value;
        const icon = document.querySelector('input[name="new-set-icon"]:checked').value;

        await apiFetch('api/slides.php?action=create_set', 'POST', { name, icon });
        document.getElementById('new-set-name').value = '';
        document.getElementById('icon-folder').checked = true;
        document.getElementById('selected-icon-display').textContent = 'folder';
        loadSets();
    });

    document.getElementById('btn-reorder-sets')?.addEventListener('click', async () => {
        try {
            const data = await apiFetch('api/slides.php?action=list_sets');
            if (data && data.sets && reorderSetsList) {
                const sets = data.sets.sort((a, b) => a.display_order - b.display_order);
                reorderSetsIds = sets.map((s) => s.id);
                reorderSetsList.innerHTML = sets.map((s) => `
                    <div class="reorder-item reorder-list-item" draggable="true" data-id="${escapeHtml(s.id)}">
                        <span class="material-symbols-outlined drag-handle">drag_indicator</span>
                        <span class="material-symbols-outlined list-icon">${escapeHtml(s.icon || 'folder')}</span>
                        ${escapeHtml(s.name)} ${s.is_active ? '(ACTIVE)' : ''}
                    </div>
                `).join('');

                setupDragAndDrop(reorderSetsList, (newOrder) => {
                    reorderSetsIds = newOrder;
                });

                bindModalBackdropClose(reorderSetsModal);
                openModal(reorderSetsModal);
            }
        } catch (e) {
            console.error('Failed to load sets for reorder', e);
        }
    });

    document.getElementById('btn-close-reorder-sets')?.addEventListener('click', () => {
        closeModal(reorderSetsModal);
    });

    document.getElementById('btn-save-reorder-sets')?.addEventListener('click', async () => {
        try {
            await apiFetch('api/slides.php?action=reorder_sets', 'POST', { ordered_ids: reorderSetsIds });
            closeModal(reorderSetsModal);
            Toast.show('Slide set order saved', 'success');
            loadSets();
        } catch (e) {
            console.error('Failed to reorder sets', e);
        }
    });

    return { loadSets };
}
