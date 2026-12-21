// js/displayboard/slides/org-chart-slide.js
import { apiFetch } from '../../api.js';
import { escapeHtml } from '../../utils/sanitize.js';
import { openModal, closeModal, bindModalBackdropClose } from '../../utils/modal.js';
import { buildOrgChartSlideMarkup } from '../../utils/org-chart-slides.js';

/**
 * Creates the controller managing Org Chart data cache, slide rendering, and settings dialog.
 *
 * @param {Object} deps
 */
export function createOrgChartSlideController({ getSlides, createSlide, updateSlide }) {
    let orgChartsCache = [];
    let orgChartsLoaded = false;

    const dialog = document.getElementById('org-chart-slide-dialog');
    bindModalBackdropClose(dialog);

    async function ensureLoaded(forceRefresh = false) {
        if (orgChartsLoaded && !forceRefresh) return orgChartsCache;
        try {
            const res = await apiFetch('api/org_charts.php?action=list');
            orgChartsCache = Array.isArray(res?.charts) ? res.charts : [];
            orgChartsLoaded = true;
        } catch (e) {
            console.error('Failed to load org charts', e);
            orgChartsCache = [];
        }
        return orgChartsCache;
    }

    function getCache() {
        return orgChartsCache;
    }

    function renderMarkup(slide, data, editMode) {
        return buildOrgChartSlideMarkup(slide, data, orgChartsCache, editMode);
    }

    async function openDialog(slideId = null) {
        if (!dialog) return;
        await ensureLoaded();

        const selectEl = document.getElementById('org-chart-slide-select');
        const titleEl = document.getElementById('org-chart-slide-title');
        document.getElementById('org-chart-slide-id').value = slideId ? String(slideId) : '';

        if (selectEl) {
            if (orgChartsCache.length === 0) {
                selectEl.innerHTML = '<option value="">No org charts created yet (add in Admin -> Squadron -> Org Charts)</option>';
            } else {
                selectEl.innerHTML = orgChartsCache.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
            }
        }

        if (slideId) {
            const slide = getSlides().find((s) => s.id == slideId);
            const data = slide ? JSON.parse(slide.content || '{}') : {};
            if (selectEl && data.orgChartId) selectEl.value = String(data.orgChartId);
            if (titleEl) titleEl.value = data.title || '';
        } else if (titleEl) {
            titleEl.value = '';
        }

        openModal(dialog);
    }

    function closeDialog() {
        closeModal(dialog);
    }

    document.getElementById('btn-cancel-org-chart-dialog')?.addEventListener('click', closeDialog);

    document.getElementById('org-chart-slide-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const slideId = document.getElementById('org-chart-slide-id')?.value || '';
        const orgChartId = parseInt(document.getElementById('org-chart-slide-select')?.value || '0', 10);
        if (!orgChartId) return;

        const payload = {
            orgChartId,
            title: document.getElementById('org-chart-slide-title')?.value.trim() || ''
        };
        if (slideId) {
            await updateSlide(slideId, 'org_chart', payload);
        } else {
            await createSlide('org_chart', payload);
        }
        closeDialog();
    });

    return {
        ensureLoaded,
        getCache,
        renderMarkup,
        openDialog,
        closeDialog
    };
}
