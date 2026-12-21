// js/displayboard/slides/awards-slide.js
import { apiFetch } from '../../api.js';
import { escapeHtml } from '../../utils/sanitize.js';
import { openModal, closeModal, bindModalBackdropClose } from '../../utils/modal.js';
import { AWARD_CATEGORIES } from '../../utils/awards-catalogue.js';
import { buildAwardsSlidePages } from '../../utils/awards-slides.js';

/**
 * Creates the controller managing Awards slide data cache, pagination, and configuration dialog.
 *
 * @param {Object} deps
 */
export function createAwardsSlideController({ getSlides, createSlide, updateSlide }) {
    let awardsDataCache = [];
    let awardsDataLoaded = false;

    const dialog = document.getElementById('awards-slide-dialog');
    if (dialog) {
        bindModalBackdropClose(dialog, () => { dialog.returnValue = ''; });
    }

    async function ensureLoaded(forceRefresh = false) {
        if (awardsDataLoaded && !forceRefresh) return awardsDataCache;
        try {
            const res = await apiFetch('api/awards.php?action=list');
            awardsDataCache = Array.isArray(res?.awards) ? res.awards : [];
            awardsDataLoaded = true;
        } catch (e) {
            console.error('Failed to load awards dataset', e);
            awardsDataCache = [];
        }
        return awardsDataCache;
    }

    function getCache() {
        return awardsDataCache;
    }

    function buildPages(slide, data, options) {
        return buildAwardsSlidePages(slide, data, awardsDataCache, options);
    }

    function populateCategories(mode, selectedCat = 'all') {
        const catSelect = document.getElementById('awards-slide-category');
        if (!catSelect) return;
        const catOpts = AWARD_CATEGORIES.map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
        if (mode === 'honour' || mode === 'individual') {
            catSelect.innerHTML = `${catOpts}<option value="Special">Special / Other</option>`;
            catSelect.value = selectedCat && selectedCat !== 'all' ? selectedCat : 'DofE';
        } else {
            catSelect.innerHTML = `<option value="all">All Categories</option>${catOpts}`;
            catSelect.value = selectedCat || 'all';
        }
        populateLevels();
    }

    function populateLevels(selectedLevel = '') {
        const catSelect = document.getElementById('awards-slide-category');
        const levelSelect = document.getElementById('awards-slide-level-select');
        const customLevel = document.getElementById('awards-slide-level-custom');
        if (!catSelect || !levelSelect || !customLevel) return;

        const catMeta = AWARD_CATEGORIES.find((c) => c.name === catSelect.value);
        if (catMeta) {
            levelSelect.classList.remove('hidden');
            customLevel.classList.add('hidden');
            levelSelect.innerHTML = catMeta.levels
                .map((l) => `<option value="${escapeHtml(l.label)}">${escapeHtml(l.shortLabel || l.label)}</option>`)
                .join('');
            if (selectedLevel) levelSelect.value = selectedLevel;
        } else {
            levelSelect.classList.add('hidden');
            customLevel.classList.remove('hidden');
            customLevel.value = selectedLevel || customLevel.value;
        }
    }

    function syncVisibility() {
        const mode = document.getElementById('awards-slide-mode')?.value || 'recent';
        const timelineVal = document.getElementById('awards-slide-timeline')?.value || '3m';

        document.getElementById('awards-opt-timeline-wrap')?.classList.toggle('hidden', mode === 'individual');
        document.getElementById('awards-opt-since-wrap')?.classList.toggle('hidden', timelineVal !== 'since' || mode === 'individual');
        document.getElementById('awards-opt-category-wrap')?.classList.toggle('hidden', mode === 'summary');
        document.getElementById('awards-opt-toggles-wrap')?.classList.toggle('hidden', mode !== 'honour' && mode !== 'summary');
        document.getElementById('awards-opt-hide-empty-wrap')?.classList.toggle('hidden', mode !== 'summary');
        document.getElementById('awards-opt-individual-wrap')?.classList.toggle('hidden', mode !== 'individual');
    }

    async function openDialog(slideId = null) {
        if (!dialog) return;
        await ensureLoaded();

        const form = document.getElementById('awards-slide-form');
        const modeSelect = document.getElementById('awards-slide-mode');
        const titleInput = document.getElementById('awards-slide-title');
        const timelineSelect = document.getElementById('awards-slide-timeline');
        const sinceInput = document.getElementById('awards-slide-since-date');
        const highestCheck = document.getElementById('awards-slide-highest-only');
        const hideEmptyCheck = document.getElementById('awards-slide-hide-empty');
        const prefillSelect = document.getElementById('awards-slide-prefill');
        const rankSelect = document.getElementById('awards-slide-rank');
        const recipientInput = document.getElementById('awards-slide-recipient');
        const awardedDateInput = document.getElementById('awards-slide-awarded-date');
        const descInput = document.getElementById('awards-slide-description');
        const customLevelInput = document.getElementById('awards-slide-level-custom');

        document.getElementById('awards-slide-id').value = slideId ? String(slideId) : '';

        if (prefillSelect) {
            prefillSelect.innerHTML = `<option value="">-- Choose a saved award to auto-fill --</option>` +
                awardsDataCache.slice(0, 100).map((a, idx) => (
                    `<option value="${idx}">${escapeHtml(a.rank)} ${escapeHtml(a.display_name)} — ${escapeHtml(a.category)} (${escapeHtml(a.level)}) [${escapeHtml(a.awarded_date)}]</option>`
                )).join('');
        }

        if (slideId) {
            const slide = getSlides().find((s) => s.id == slideId);
            const data = slide ? JSON.parse(slide.content) : {};
            const mode = data.mode || 'recent';
            modeSelect.value = mode;
            titleInput.value = data.title || '';
            timelineSelect.value = data.timeline || (mode === 'summary' ? 'all' : '3m');
            sinceInput.value = data.sinceDate || '';
            highestCheck.checked = data.highestOnly !== false;
            hideEmptyCheck.checked = data.hideEmptyCategories !== false;
            populateCategories(mode, data.category || (mode === 'honour' ? 'DofE' : 'all'));
            populateLevels(data.level || '');
            rankSelect.value = data.rank || 'Cdt';
            recipientInput.value = data.recipient || '';
            awardedDateInput.value = data.awardedDate || '';
            descInput.value = data.description || '';
        } else {
            form?.reset();
            document.getElementById('awards-slide-id').value = '';
            modeSelect.value = 'recent';
            titleInput.value = 'Recent Cadet Awards';
            timelineSelect.value = '3m';
            highestCheck.checked = true;
            hideEmptyCheck.checked = true;
            customLevelInput.value = '';
            populateCategories('recent', 'all');
        }

        syncVisibility();
        openModal(dialog);
    }

    function closeDialog() {
        closeModal(dialog);
    }

    document.getElementById('awards-slide-mode')?.addEventListener('change', (e) => {
        const mode = e.target.value;
        const titleInput = document.getElementById('awards-slide-title');
        const timelineSelect = document.getElementById('awards-slide-timeline');
        if (mode === 'summary') {
            timelineSelect.value = 'all';
            if (!titleInput.value || titleInput.value.startsWith('Recent ') || titleInput.value.includes('Roll of Honour')) {
                titleInput.value = 'Squadron Qualification Summary';
            }
        } else if (mode === 'honour') {
            timelineSelect.value = 'all';
            populateCategories('honour', 'DofE');
            titleInput.value = 'DofE Roll of Honour';
        } else if (mode === 'recent') {
            timelineSelect.value = '3m';
            populateCategories('recent', 'all');
            titleInput.value = 'Recent Cadet Awards';
        } else if (mode === 'individual') {
            populateCategories('individual', 'First Aid');
            titleInput.value = 'Cadet Achievement';
        }
        syncVisibility();
    });

    document.getElementById('awards-slide-timeline')?.addEventListener('change', syncVisibility);
    document.getElementById('awards-slide-category')?.addEventListener('change', () => {
        const mode = document.getElementById('awards-slide-mode')?.value;
        const cat = document.getElementById('awards-slide-category')?.value;
        if (mode === 'honour' && cat && cat !== 'all') {
            document.getElementById('awards-slide-title').value = `${cat} Roll of Honour`;
        }
        populateLevels();
    });

    document.getElementById('awards-slide-prefill')?.addEventListener('change', (e) => {
        const idx = e.target.value;
        if (idx === '') return;
        const rec = awardsDataCache[Number(idx)];
        if (!rec) return;
        document.getElementById('awards-slide-rank').value = rec.rank || 'Cdt';
        document.getElementById('awards-slide-recipient').value = rec.display_name || '';
        populateCategories('individual', rec.category || 'Special');
        populateLevels(rec.level || '');
        document.getElementById('awards-slide-awarded-date').value = rec.awarded_date || '';
        document.getElementById('awards-slide-title').value = `${rec.rank} ${rec.display_name} — ${rec.level}`;
    });

    document.getElementById('btn-cancel-awards-dialog')?.addEventListener('click', () => {
        if (dialog) dialog.returnValue = 'cancel';
        closeDialog();
    });

    dialog?.addEventListener('close', () => {
        dialog.returnValue = '';
    });

    document.getElementById('awards-slide-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const slideId = document.getElementById('awards-slide-id')?.value || '';
        const mode = document.getElementById('awards-slide-mode')?.value || 'recent';
        const category = document.getElementById('awards-slide-category')?.value || 'all';
        const isSpecialCat = category === 'Special';
        const level = isSpecialCat
            ? (document.getElementById('awards-slide-level-custom')?.value.trim() || '')
            : (document.getElementById('awards-slide-level-select')?.value || '');

        let existingData = {};
        if (slideId) {
            const existingSlide = getSlides().find((s) => s.id == slideId);
            if (existingSlide) existingData = JSON.parse(existingSlide.content);
        }

        const payload = {
            ...existingData,
            mode,
            title: document.getElementById('awards-slide-title')?.value.trim() || 'Cadet Awards',
            timeline: document.getElementById('awards-slide-timeline')?.value || '3m',
            sinceDate: document.getElementById('awards-slide-since-date')?.value || '',
            category: mode === 'summary' ? 'all' : category,
            highestOnly: document.getElementById('awards-slide-highest-only')?.checked !== false,
            hideEmptyCategories: document.getElementById('awards-slide-hide-empty')?.checked !== false,
            rank: document.getElementById('awards-slide-rank')?.value || 'Cdt',
            recipient: document.getElementById('awards-slide-recipient')?.value.trim() || '',
            level,
            awardedDate: document.getElementById('awards-slide-awarded-date')?.value || '',
            description: document.getElementById('awards-slide-description')?.value.trim() || ''
        };

        if (slideId) {
            await updateSlide(slideId, 'awards', payload);
        } else {
            await createSlide('awards', payload);
        }
        closeDialog();
    });

    return {
        ensureLoaded,
        getCache,
        buildPages,
        openDialog,
        closeDialog
    };
}
