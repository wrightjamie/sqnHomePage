// js/displayboard/slides/map-slide.js
import { apiFetch } from '../../api.js';
import { escapeHtml, sanitizeUrl } from '../../utils/sanitize.js';
import { openModal, closeModal, bindModalBackdropClose } from '../../utils/modal.js';
import {
    DEFAULT_MAP_CENTRE,
    buildMapSlideMarkup,
    computeBoundsFromLocations,
    destroyAllMapInstances,
    mountMapSlide,
    refreshActiveMapSize,
    selectSlideLocations
} from '../../utils/map-slides.js';

export { destroyAllMapInstances, refreshActiveMapSize };

/**
 * Creates the controller managing Area Map data cache, Leaflet rendering, location detail dialog, and settings dialog.
 *
 * @param {Object} deps
 */
export function createMapSlideController({
    getSlides,
    createSlide,
    updateSlide,
    isPaused,
    isEditMode,
    pauseForDetail,
    resumeAfterDetail
}) {
    let mapLocationsCache = [];
    let mapLocationsLoaded = false;
    let mapDetailWasPlaying = false;
    let mapPreviewInstance = null;
    let mapPreviewMarkersLayer = null;

    const mapSlideDialog = document.getElementById('map-slide-dialog');
    const mapDetailDialog = document.getElementById('map-location-detail-dialog');

    bindModalBackdropClose(mapSlideDialog);
    bindModalBackdropClose(mapDetailDialog);

    async function ensureLoaded(forceRefresh = false) {
        if (mapLocationsLoaded && !forceRefresh) return mapLocationsCache;
        try {
            const res = await apiFetch('api/map_locations.php?action=list');
            mapLocationsCache = Array.isArray(res?.locations) ? res.locations : [];
            mapLocationsLoaded = true;
        } catch (e) {
            console.error('Failed to load map locations', e);
            mapLocationsCache = [];
        }
        return mapLocationsCache;
    }

    function getCache() {
        return mapLocationsCache;
    }

    function renderMarkup(slide, data, editMode) {
        return buildMapSlideMarkup(slide, data, mapLocationsCache, editMode);
    }

    function openDetailDialog(loc) {
        if (!mapDetailDialog || !loc) return;
        const logoWrap = document.getElementById('map-detail-logo-wrap');
        const catEl = document.getElementById('map-detail-category');
        const titleEl = document.getElementById('map-detail-title');
        const descEl = document.getElementById('map-detail-description');

        if (logoWrap) {
            const safeLogo = loc.logo_url ? sanitizeUrl(loc.logo_url) : '';
            logoWrap.innerHTML = safeLogo
                ? `<img src="${escapeHtml(safeLogo)}" alt="" class="map-detail-logo">`
                : `<span class="map-featured-logo-fallback">${escapeHtml(loc.short_label || (loc.category || 'LOC').slice(0, 3).toUpperCase())}</span>`;
        }
        if (catEl) catEl.textContent = loc.category || 'Location';
        if (titleEl) titleEl.textContent = loc.name || '';
        if (descEl) {
            descEl.innerHTML = loc.description
                ? loc.description
                : '<p class="text-muted">No description added for this location.</p>';
        }

        mapDetailWasPlaying = !isPaused() && !isEditMode();
        if (mapDetailWasPlaying) {
            pauseForDetail();
        }
        openModal(mapDetailDialog);
    }

    function mountMaps(slides) {
        (slides || []).forEach((s) => {
            if (s.type !== 'map') return;
            const slideEl = document.getElementById(`slide-${s.id}`);
            if (!slideEl) return;
            try {
                const data = JSON.parse(s.content || '{}');
                mountMapSlide(slideEl, s, data, mapLocationsCache, {
                    onMarkerClick: openDetailDialog
                });
            } catch (e) {
                console.error('Failed to mount map slide', s.id, e);
            }
        });
    }

    document.getElementById('btn-close-map-detail')?.addEventListener('click', () => {
        closeModal(mapDetailDialog);
    });

    mapDetailDialog?.addEventListener('close', () => {
        if (mapDetailWasPlaying && !isPaused() && !isEditMode()) {
            resumeAfterDetail();
        }
        mapDetailWasPlaying = false;
    });

    function getCheckedLocationIds() {
        const checkboxes = document.querySelectorAll('#map-slide-locations-list input[type="checkbox"]:checked');
        return Array.from(checkboxes).map((cb) => parseInt(cb.value, 10)).filter((id) => id > 0);
    }

    function refreshPreviewPins() {
        if (!mapPreviewInstance || typeof window.L === 'undefined') return;
        if (!mapPreviewMarkersLayer) {
            mapPreviewMarkersLayer = window.L.layerGroup().addTo(mapPreviewInstance);
        }
        mapPreviewMarkersLayer.clearLayers();
        const checkedIds = getCheckedLocationIds();
        const selected = selectSlideLocations(mapLocationsCache, checkedIds);
        selected.forEach((loc) => {
            if (!Number.isFinite(Number(loc.latitude)) || !Number.isFinite(Number(loc.longitude))) return;
            window.L.circleMarker([Number(loc.latitude), Number(loc.longitude)], {
                radius: 7,
                weight: 2,
                fillOpacity: 0.85
            }).bindTooltip(loc.short_label || loc.name).addTo(mapPreviewMarkersLayer);
        });
    }

    function initPreview(initialData) {
        const previewEl = document.getElementById('map-slide-preview');
        if (!previewEl || typeof window.L === 'undefined') return;

        if (!mapPreviewInstance) {
            mapPreviewInstance = window.L.map(previewEl, {
                center: [DEFAULT_MAP_CENTRE.lat, DEFAULT_MAP_CENTRE.lng],
                zoom: DEFAULT_MAP_CENTRE.zoom
            });
            window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19,
                attribution: '&copy; OpenStreetMap contributors'
            }).addTo(mapPreviewInstance);
        }

        refreshPreviewPins();

        setTimeout(() => {
            if (!mapPreviewInstance) return;
            mapPreviewInstance.invalidateSize({ animate: false });
            const b = initialData?.bounds;
            if (b && Number.isFinite(Number(b.north)) && Number.isFinite(Number(b.south)) && Number.isFinite(Number(b.east)) && Number.isFinite(Number(b.west))) {
                mapPreviewInstance.fitBounds([[Number(b.south), Number(b.west)], [Number(b.north), Number(b.east)]], { animate: false });
            } else if (initialData?.centre?.lat != null && initialData?.centre?.lng != null) {
                mapPreviewInstance.setView([Number(initialData.centre.lat), Number(initialData.centre.lng)], Number(initialData.zoom || 10), { animate: false });
            } else {
                const selected = selectSlideLocations(mapLocationsCache, initialData?.locationIds || []);
                const auto = computeBoundsFromLocations(selected);
                if (auto) {
                    mapPreviewInstance.fitBounds([[auto.south, auto.west], [auto.north, auto.east]], { animate: false });
                } else {
                    mapPreviewInstance.setView([DEFAULT_MAP_CENTRE.lat, DEFAULT_MAP_CENTRE.lng], DEFAULT_MAP_CENTRE.zoom, { animate: false });
                }
            }
        }, 60);
    }

    async function openDialog(slideId = null) {
        if (!mapSlideDialog) return;
        await ensureLoaded();

        const existingSlide = slideId ? getSlides().find((s) => s.id == slideId) : null;
        const data = existingSlide ? JSON.parse(existingSlide.content || '{}') : {};

        document.getElementById('map-slide-id').value = slideId ? String(slideId) : '';
        document.getElementById('map-slide-title').value = data.title || 'Area Map';
        document.getElementById('map-slide-show-labels').checked = data.showLabels !== false;
        document.getElementById('map-slide-show-featured').checked = data.showFeaturedCard !== false;

        const selectedSet = new Set(Array.isArray(data.locationIds) ? data.locationIds.map(Number) : []);
        const listEl = document.getElementById('map-slide-locations-list');
        if (listEl) {
            if (mapLocationsCache.length === 0) {
                listEl.innerHTML = '<p class="text-sm text-muted m-0">No locations found. Add locations in Admin &rarr; Squadron &rarr; Map Locations.</p>';
            } else {
                listEl.innerHTML = mapLocationsCache.map((loc) => {
                    const checked = selectedSet.size === 0 || selectedSet.has(Number(loc.id)) ? 'checked' : '';
                    return `
                        <label class="awards-dialog-check">
                            <input type="checkbox" value="${loc.id}" data-category="${escapeHtml(loc.category)}" ${checked}>
                            <span>${escapeHtml(loc.name)} <small class="text-muted">(${escapeHtml(loc.category)})</small></span>
                        </label>
                    `;
                }).join('');
            }
        }

        openModal(mapSlideDialog);
        initPreview(data);
    }

    function closeDialog() {
        closeModal(mapSlideDialog);
    }

    document.getElementById('map-slide-locations-list')?.addEventListener('change', refreshPreviewPins);

    document.getElementById('map-dialog-category-actions')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-map-select]');
        if (!btn) return;
        const mode = btn.getAttribute('data-map-select');
        const boxes = document.querySelectorAll('#map-slide-locations-list input[type="checkbox"]');
        boxes.forEach((cb) => {
            if (mode === 'all') cb.checked = true;
            else if (mode === 'none') cb.checked = false;
            else cb.checked = cb.getAttribute('data-category') === mode;
        });
        refreshPreviewPins();
    });

    document.getElementById('btn-map-fit-selected')?.addEventListener('click', () => {
        if (!mapPreviewInstance) return;
        const checkedIds = getCheckedLocationIds();
        const selected = selectSlideLocations(mapLocationsCache, checkedIds);
        const auto = computeBoundsFromLocations(selected);
        if (auto) {
            mapPreviewInstance.fitBounds([[auto.south, auto.west], [auto.north, auto.east]], { animate: false });
        }
    });

    document.getElementById('btn-cancel-map-dialog')?.addEventListener('click', closeDialog);

    document.getElementById('map-slide-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const slideId = document.getElementById('map-slide-id')?.value || '';
        const title = document.getElementById('map-slide-title')?.value.trim() || 'Area Map';
        const locationIds = getCheckedLocationIds();
        const showLabels = document.getElementById('map-slide-show-labels')?.checked !== false;
        const showFeaturedCard = document.getElementById('map-slide-show-featured')?.checked !== false;

        let centre = { lat: DEFAULT_MAP_CENTRE.lat, lng: DEFAULT_MAP_CENTRE.lng };
        let zoom = DEFAULT_MAP_CENTRE.zoom;
        let bounds = null;
        if (mapPreviewInstance) {
            const c = mapPreviewInstance.getCenter();
            const b = mapPreviewInstance.getBounds();
            centre = { lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) };
            zoom = mapPreviewInstance.getZoom();
            bounds = {
                north: Number(b.getNorth().toFixed(6)),
                south: Number(b.getSouth().toFixed(6)),
                east: Number(b.getEast().toFixed(6)),
                west: Number(b.getWest().toFixed(6))
            };
        }

        const payload = {
            title,
            locationIds,
            centre,
            zoom,
            bounds,
            autoFit: false,
            showLabels,
            showFeaturedCard
        };

        if (slideId) {
            await updateSlide(slideId, 'map', payload);
        } else {
            await createSlide('map', payload);
        }
        closeDialog();
    });

    return {
        ensureLoaded,
        getCache,
        renderMarkup,
        mountMaps,
        openDetailDialog,
        openDialog,
        closeDialog
    };
}
