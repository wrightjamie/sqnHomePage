// js/displayboard/slides/flights-slide.js
import { apiFetch } from '../../api.js';
import { openModal, closeModal, bindModalBackdropClose } from '../../utils/modal.js';
import { buildFlightsSlidePages } from '../../utils/flights-slides.js';

/**
 * Creates the controller managing Flights data cache, pagination, and settings dialog.
 *
 * @param {Object} deps
 */
export function createFlightsSlideController({ getSlides, createSlide, updateSlide }) {
    let flightsDataCache = [];
    let flightsDataLoaded = false;

    const dialog = document.getElementById('flights-slide-dialog');
    bindModalBackdropClose(dialog);

    async function ensureLoaded(forceRefresh = false) {
        if (flightsDataLoaded && !forceRefresh) return flightsDataCache;
        try {
            const res = await apiFetch('api/flights.php?action=list');
            flightsDataCache = Array.isArray(res?.flights) ? res.flights : [];
            flightsDataLoaded = true;
        } catch (e) {
            console.error('Failed to load flights data', e);
            flightsDataCache = [];
        }
        return flightsDataCache;
    }

    function getCache() {
        return flightsDataCache;
    }

    function buildPages(slide, data, options) {
        return buildFlightsSlidePages(slide, data, flightsDataCache, options);
    }

    function openDialog(slideId = null) {
        if (!dialog) return;
        document.getElementById('flights-slide-id').value = slideId ? String(slideId) : '';
        const titleEl = document.getElementById('flights-slide-title');
        const layoutEl = document.getElementById('flights-slide-layout');
        const countsEl = document.getElementById('flights-slide-show-counts');

        if (slideId) {
            const slide = getSlides().find((s) => s.id == slideId);
            const data = slide ? JSON.parse(slide.content || '{}') : {};
            if (titleEl) titleEl.value = data.title || 'Squadron Flights';
            if (layoutEl) layoutEl.value = data.layout === 'per_flight' ? 'per_flight' : 'board';
            if (countsEl) countsEl.checked = data.showCounts !== false;
        } else {
            if (titleEl) titleEl.value = 'Squadron Flights';
            if (layoutEl) layoutEl.value = 'board';
            if (countsEl) countsEl.checked = true;
        }

        openModal(dialog);
    }

    function closeDialog() {
        closeModal(dialog);
    }

    document.getElementById('btn-cancel-flights-dialog')?.addEventListener('click', closeDialog);

    document.getElementById('flights-slide-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const slideId = document.getElementById('flights-slide-id')?.value || '';
        const payload = {
            title: document.getElementById('flights-slide-title')?.value.trim() || 'Squadron Flights',
            layout: document.getElementById('flights-slide-layout')?.value === 'per_flight' ? 'per_flight' : 'board',
            showCounts: document.getElementById('flights-slide-show-counts')?.checked !== false
        };
        if (slideId) {
            await updateSlide(slideId, 'flights', payload);
        } else {
            await createSlide('flights', payload);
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
