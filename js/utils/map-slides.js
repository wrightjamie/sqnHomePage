// js/utils/map-slides.js
import { escapeHtml, sanitizeUrl } from './sanitize.js';

export const DEFAULT_MAP_CENTRE = { lat: 52.8, lng: -1.5, zoom: 6 };

const activeMapInstances = new Map();

/**
 * Filters locations by slide `locationIds` (empty array means include all).
 *
 * @param {Array<Object>} locations - All saved map locations.
 * @param {Array<number>} locationIds - Selected location IDs.
 * @returns {Array<Object>} Matching locations.
 */
export function selectSlideLocations(locations, locationIds) {
    const list = Array.isArray(locations) ? locations : [];
    const ids = Array.isArray(locationIds) ? locationIds.map((id) => Number(id)).filter((id) => id > 0) : [];
    if (ids.length === 0) return list;
    const idSet = new Set(ids);
    return list.filter((loc) => idSet.has(Number(loc.id)));
}

/**
 * Computes `{ north, south, east, west }` bounds enclosing the given locations with padding.
 *
 * @param {Array<Object>} locations - Selected map locations.
 * @returns {{ north: number, south: number, east: number, west: number } | null}
 */
export function computeBoundsFromLocations(locations) {
    const valid = (Array.isArray(locations) ? locations : []).filter(
        (l) => Number.isFinite(Number(l.latitude)) && Number.isFinite(Number(l.longitude))
    );
    if (valid.length === 0) return null;

    if (valid.length === 1) {
        const lat = Number(valid[0].latitude);
        const lng = Number(valid[0].longitude);
        return {
            north: lat + 0.015,
            south: lat - 0.015,
            east: lng + 0.025,
            west: lng - 0.025
        };
    }

    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    for (const loc of valid) {
        const lat = Number(loc.latitude);
        const lng = Number(loc.longitude);
        if (lat > north) north = lat;
        if (lat < south) south = lat;
        if (lng > east) east = lng;
        if (lng < west) west = lng;
    }

    const latPad = Math.max(0.01, (north - south) * 0.14);
    const lngPad = Math.max(0.015, (east - west) * 0.14);
    return {
        north: Math.min(89.9, north + latPad),
        south: Math.max(-89.9, south - latPad),
        east: Math.min(179.9, east + lngPad),
        west: Math.max(-179.9, west - lngPad)
    };
}

/**
 * Builds the HTML markup for an Area Map slide.
 *
 * @param {Object} slide - Slide DB record.
 * @param {Object} data - Parsed slide JSON content.
 * @param {Array<Object>} locations - Saved map locations.
 * @param {boolean} editMode - Whether edit mode is active.
 * @returns {string} HTML string for `.slide-content`.
 */
export function buildMapSlideMarkup(slide, data, locations, editMode = false) {
    const selected = selectSlideLocations(locations, data?.locationIds);
    const titleText = data?.title || 'Area Map';
    const titleHtml = editMode
        ? `<div class="editable-container" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="title">
                <h1>${escapeHtml(titleText)}</h1>
                <span class="material-symbols-outlined edit-marker">edit</span>
           </div>`
        : `<h1>${escapeHtml(titleText)}</h1>`;

    const settingsBtn = editMode
        ? `<button type="button" class="btn-primary map-settings-btn" data-action="openMapSettings" data-id="${escapeHtml(slide.id)}" title="Map Slide Settings"><span class="material-symbols-outlined">tune</span></button>`
        : '';

    const singleLoc = selected.length === 1 ? selected[0] : null;
    const showFeatured = Boolean(singleLoc && singleLoc.description && data?.showFeaturedCard !== false);

    let featuredHtml = '';
    if (showFeatured) {
        const safeLogo = singleLoc.logo_url ? sanitizeUrl(singleLoc.logo_url) : '';
        const badgeHtml = safeLogo
            ? `<img src="${escapeHtml(safeLogo)}" alt="" class="map-featured-logo">`
            : `<span class="map-featured-logo-fallback">${escapeHtml(singleLoc.short_label || singleLoc.category.slice(0, 3).toUpperCase())}</span>`;
        featuredHtml = `
            <aside class="map-featured-card">
                <div class="map-featured-head">
                    ${badgeHtml}
                    <div>
                        <span class="map-featured-category">${escapeHtml(singleLoc.category || 'Location')}</span>
                        <h2 class="map-featured-title">${escapeHtml(singleLoc.name)}</h2>
                    </div>
                </div>
                <div class="map-featured-body">${singleLoc.description}</div>
            </aside>
        `;
    }

    const emptyNotice = selected.length === 0
        ? `<div class="map-empty-overlay">No map locations selected yet.</div>`
        : '';

    return `
        <div class="slide-content slide-content-map">
            <header class="map-slide-header">
                <div class="map-slide-title-group">
                    ${titleHtml}
                </div>
                ${settingsBtn ? `<div class="map-slide-header-meta">${settingsBtn}</div>` : ''}
            </header>
            <div class="map-slide-layout${showFeatured ? ' map-slide-layout--featured' : ''}">
                <div class="map-slide-stage">
                    <div class="map-slide-canvas" id="map-canvas-${escapeHtml(slide.id)}" data-map-slide-id="${escapeHtml(slide.id)}"></div>
                    ${emptyNotice}
                </div>
                ${featuredHtml}
            </div>
        </div>
    `;
}

function buildMarkerIconHtml(loc, showLabels) {
    const safeLogo = loc.logo_url ? sanitizeUrl(loc.logo_url) : '';
    const isHome = Number(loc.is_home) === 1;
    const badgeInner = safeLogo
        ? `<img src="${escapeHtml(safeLogo)}" alt="${escapeHtml(loc.name)}" class="map-marker-img">`
        : `<span class="map-marker-fallback">${escapeHtml(loc.short_label || loc.name.slice(0, 4))}</span>`;
    const labelHtml = showLabels
        ? `<span class="map-marker-label">${escapeHtml(loc.short_label || loc.name)}</span>`
        : '';

    return `
        <div class="map-marker-wrap${isHome ? ' map-marker-wrap--home' : ''}">
            <div class="map-marker-pin${isHome ? ' map-marker-pin--home' : ''}">
                ${badgeInner}
            </div>
            ${labelHtml}
        </div>
    `;
}

function applyMapViewport(map, data, selectedLocations) {
    if (!map) return;
    const bounds = data?.bounds;
    if (
        bounds
        && Number.isFinite(Number(bounds.north))
        && Number.isFinite(Number(bounds.south))
        && Number.isFinite(Number(bounds.east))
        && Number.isFinite(Number(bounds.west))
    ) {
        map.fitBounds(
            [
                [Number(bounds.south), Number(bounds.west)],
                [Number(bounds.north), Number(bounds.east)]
            ],
            { animate: false, padding: [18, 18] }
        );
        return;
    }

    if (data?.autoFit !== false && selectedLocations.length > 0) {
        const auto = computeBoundsFromLocations(selectedLocations);
        if (auto) {
            map.fitBounds(
                [
                    [auto.south, auto.west],
                    [auto.north, auto.east]
                ],
                { animate: false, padding: [24, 24] }
            );
            return;
        }
    }

    const lat = Number.isFinite(Number(data?.centre?.lat)) ? Number(data.centre.lat) : DEFAULT_MAP_CENTRE.lat;
    const lng = Number.isFinite(Number(data?.centre?.lng)) ? Number(data.centre.lng) : DEFAULT_MAP_CENTRE.lng;
    const zoom = Number.isFinite(Number(data?.zoom)) ? Number(data.zoom) : DEFAULT_MAP_CENTRE.zoom;
    map.setView([lat, lng], zoom, { animate: false });
}

/**
 * Destroys all mounted Leaflet instances before DOM slide re-renders.
 */
export function destroyAllMapInstances() {
    for (const entry of activeMapInstances.values()) {
        try {
            entry.map.remove();
        } catch (e) {
            // Ignore cleanup errors on detached nodes
        }
    }
    activeMapInstances.clear();
}

/**
 * Mounts a display-locked Leaflet street map on a rendered map slide element.
 *
 * @param {HTMLElement} slideEl - `.slide` DOM element.
 * @param {Object} slide - Slide DB record.
 * @param {Object} data - Parsed slide content.
 * @param {Array<Object>} locations - All saved locations.
 * @param {Object} [options] - `{ onMarkerClick, leafletLib }`.
 */
export function mountMapSlide(slideEl, slide, data, locations, options = {}) {
    const L = options.leafletLib || (typeof window !== 'undefined' ? window.L : null);
    if (!L || !slideEl) return null;

    const canvas = slideEl.querySelector('.map-slide-canvas');
    if (!canvas) return null;

    const key = String(slide.id);
    if (activeMapInstances.has(key)) {
        try {
            activeMapInstances.get(key).map.remove();
        } catch (e) {
            // Ignore cleanup errors
        }
        activeMapInstances.delete(key);
    }

    const selected = selectSlideLocations(locations, data?.locationIds);
    const map = L.map(canvas, {
        dragging: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        boxZoom: false,
        keyboard: false,
        touchZoom: false,
        zoomControl: false,
        attributionControl: true
    });

    const voyager = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap &copy; CARTO'
    });
    voyager.on('tileerror', () => {
        if (!map._osmFallbackAdded) {
            map._osmFallbackAdded = true;
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19,
                attribution: '&copy; OpenStreetMap'
            }).addTo(map);
        }
    });
    voyager.addTo(map);

    const showLabels = data?.showLabels !== false;
    for (const loc of selected) {
        const lat = Number(loc.latitude);
        const lng = Number(loc.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        const icon = L.divIcon({
            className: 'map-div-icon',
            html: buildMarkerIconHtml(loc, showLabels),
            iconSize: [44, 44],
            iconAnchor: [22, 22]
        });

        const marker = L.marker([lat, lng], {
            icon,
            zIndexOffset: Number(loc.is_home) === 1 ? 500 : 0
        }).addTo(map);

        if (typeof options.onMarkerClick === 'function') {
            marker.on('click', () => options.onMarkerClick(loc));
        }
    }

    applyMapViewport(map, data, selected);
    activeMapInstances.set(key, { map, data, selected });
    return map;
}

/**
 * Refreshes Leaflet container dimensions and reapplies target bounds when a slide becomes active or resizes.
 *
 * @param {HTMLElement|null} slideEl - Target slide element (or null to refresh all mounted maps).
 */
export function refreshActiveMapSize(slideEl = null) {
    if (slideEl) {
        const canvas = slideEl.querySelector('.map-slide-canvas');
        if (!canvas) return;
        const entry = activeMapInstances.get(String(canvas.dataset.mapSlideId || ''));
        if (!entry) return;
        entry.map.invalidateSize({ animate: false });
        applyMapViewport(entry.map, entry.data, entry.selected);
        return;
    }

    for (const entry of activeMapInstances.values()) {
        entry.map.invalidateSize({ animate: false });
        applyMapViewport(entry.map, entry.data, entry.selected);
    }
}
