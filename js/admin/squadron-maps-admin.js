// js/admin/squadron-maps-admin.js
import { apiFetch } from '../api.js';
import { Toast } from '../components/Toast.js';
import { escapeHtml } from '../utils/sanitize.js';
import {
    exportZipBundle,
    getExportDateStamp,
    openDataImportDialog
} from '../utils/data-transfer.js';

let initialized = false;
let locationsCache = [];
let pickerMap = null;
let pickerMarker = null;
let descQuill = null;

const UK_DEFAULT_LAT = 52.8;
const UK_DEFAULT_LNG = -1.5;

function getEl(id) {
    return document.getElementById(id);
}

function initDescQuill() {
    if (descQuill || typeof window.Quill !== 'function') return;
    const editorHost = getEl('map-loc-desc-editor');
    if (!editorHost) return;

    descQuill = new window.Quill(editorHost, {
        theme: 'snow',
        placeholder: 'Optional details shown when a viewer clicks this pin (e.g. parade nights, facilities, contact notes)...',
        modules: {
            toolbar: [
                [{ header: [2, 3, false] }],
                ['bold', 'italic'],
                [{ list: 'ordered' }, { list: 'bullet' }],
                ['clean']
            ]
        }
    });
}

function setDescHtml(html) {
    initDescQuill();
    if (descQuill) {
        descQuill.root.innerHTML = html || '';
    }
}

function getDescHtml() {
    if (!descQuill) return '';
    const html = descQuill.root.innerHTML.trim();
    return html === '<p><br></p>' ? '' : html;
}

function updateMarkerPosition(lat, lng, panMap = false, zoomLevel = null) {
    const latInput = getEl('map-loc-lat');
    const lngInput = getEl('map-loc-lng');
    if (latInput) latInput.value = Number(lat).toFixed(6);
    if (lngInput) lngInput.value = Number(lng).toFixed(6);

    if (pickerMap && typeof window.L !== 'undefined') {
        if (!pickerMarker) {
            pickerMarker = window.L.marker([lat, lng], { draggable: true }).addTo(pickerMap);
            pickerMarker.on('dragend', () => {
                const pos = pickerMarker.getLatLng();
                updateMarkerPosition(pos.lat, pos.lng, false);
            });
        } else {
            pickerMarker.setLatLng([lat, lng]);
        }
        if (panMap) {
            pickerMap.setView([lat, lng], zoomLevel ?? Math.max(pickerMap.getZoom(), 13));
        }
    }
}

function initPickerMap() {
    if (pickerMap || typeof window.L === 'undefined') return;
    const mapHost = getEl('admin-map-picker');
    if (!mapHost) return;

    pickerMap = window.L.map(mapHost, {
        center: [UK_DEFAULT_LAT, UK_DEFAULT_LNG],
        zoom: 6
    });

    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
    }).addTo(pickerMap);

    pickerMap.on('click', (e) => {
        updateMarkerPosition(e.latlng.lat, e.latlng.lng, false);
    });
}

async function lookupPostcodeOrAddress() {
    const input = getEl('map-loc-search');
    const query = input?.value.trim() || '';
    if (!query) return;

    const btn = getEl('btn-map-loc-search');
    if (btn) btn.disabled = true;
    try {
        const ukPostcodeRe = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;
        let lat = null;
        let lng = null;
        let label = '';

        if (ukPostcodeRe.test(query)) {
            const clean = query.replace(/\s+/g, '');
            const resp = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(clean)}`);
            if (resp.ok) {
                const json = await resp.json();
                if (json?.result?.latitude != null && json?.result?.longitude != null) {
                    lat = json.result.latitude;
                    lng = json.result.longitude;
                    label = json.result.postcode;
                }
            }
        }

        if (lat == null || lng == null) {
            const nomResp = await fetch(
                `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=gb&q=${encodeURIComponent(query)}`
            );
            if (nomResp.ok) {
                const results = await nomResp.json();
                if (Array.isArray(results) && results.length > 0) {
                    lat = parseFloat(results[0].lat);
                    lng = parseFloat(results[0].lon);
                    label = results[0].display_name;
                }
            }
        }

        if (Number.isFinite(lat) && Number.isFinite(lng)) {
            initPickerMap();
            updateMarkerPosition(lat, lng, true, 14);
            Toast.show(`Located: ${label || query}`, 'success');
        } else {
            Toast.show('Location not found. Try a UK postcode or click on the map.', 'error');
        }
    } catch (err) {
        Toast.show('Lookup failed: ' + err.message, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}

function resetForm() {
    const form = getEl('map-loc-form');
    if (form) form.reset();
    if (getEl('map-loc-id')) getEl('map-loc-id').value = '';
    if (getEl('map-loc-existing-logo')) getEl('map-loc-existing-logo').value = '';
    if (getEl('map-loc-form-title')) getEl('map-loc-form-title').textContent = 'Add Map Location';
    if (getEl('btn-cancel-map-loc')) getEl('btn-cancel-map-loc').classList.add('hidden');
    if (getEl('map-loc-logo-filename')) getEl('map-loc-logo-filename').textContent = 'No file chosen';
    if (getEl('map-loc-logo-preview')) {
        getEl('map-loc-logo-preview').innerHTML = '';
        getEl('map-loc-logo-preview').classList.add('hidden');
    }
    setDescHtml('');
    if (pickerMarker && pickerMap) {
        pickerMap.removeLayer(pickerMarker);
        pickerMarker = null;
        pickerMap.setView([UK_DEFAULT_LAT, UK_DEFAULT_LNG], 6);
    }
}

function populateForm(loc) {
    if (!loc) return;
    getEl('map-loc-id').value = loc.id;
    getEl('map-loc-name').value = loc.name || '';
    getEl('map-loc-short-label').value = loc.short_label || '';
    getEl('map-loc-category').value = loc.category || 'Squadron';
    getEl('map-loc-is-home').checked = Number(loc.is_home) === 1;
    getEl('map-loc-existing-logo').value = loc.logo_url || '';
    getEl('map-loc-sort-order').value = loc.sort_order ?? 0;
    getEl('map-loc-form-title').textContent = `Edit: ${loc.name}`;
    if (getEl('map-loc-logo-filename')) getEl('map-loc-logo-filename').textContent = loc.logo_url ? 'Existing logo' : 'No file chosen';
    getEl('btn-cancel-map-loc')?.classList.remove('hidden');

    const preview = getEl('map-loc-logo-preview');
    if (preview) {
        if (loc.logo_url) {
            preview.innerHTML = `<img src="${escapeHtml(loc.logo_url)}" alt="" class="squadron-logo-preview-img"> <button type="button" class="btn btn-sm btn-secondary" id="btn-clear-map-logo">Remove Logo</button>`;
            preview.classList.remove('hidden');
            getEl('btn-clear-map-logo')?.addEventListener('click', () => {
                getEl('map-loc-existing-logo').value = '';
                preview.innerHTML = '';
                preview.classList.add('hidden');
            });
        } else {
            preview.innerHTML = '';
            preview.classList.add('hidden');
        }
    }

    setDescHtml(loc.description || '');
    initPickerMap();
    updateMarkerPosition(loc.latitude, loc.longitude, true, 13);
}

function renderLocationsList() {
    const listEl = getEl('map-loc-list');
    if (!listEl) return;

    const filterCat = getEl('map-loc-filter-category')?.value || 'all';
    const filtered = filterCat === 'all'
        ? locationsCache
        : locationsCache.filter((l) => l.category === filterCat);

    if (filtered.length === 0) {
        listEl.innerHTML = '<p class="text-muted text-sm m-0">No locations saved yet.</p>';
        return;
    }

    listEl.innerHTML = filtered.map((loc) => {
        const thumb = loc.logo_url
            ? `<img src="${escapeHtml(loc.logo_url)}" alt="" class="squadron-loc-thumb">`
            : `<span class="squadron-loc-thumb-fallback">${escapeHtml(loc.short_label || loc.category.slice(0, 3).toUpperCase())}</span>`;
        const homeBadge = Number(loc.is_home) === 1
            ? '<span class="squadron-pill squadron-pill--home">Home</span>'
            : '';
        return `
            <div class="set-item squadron-loc-row">
                <div class="flex-row align-center gap-sm min-w-0">
                    ${thumb}
                    <div class="min-w-0">
                        <div class="flex-row align-center gap-xs flex-wrap">
                            <strong>${escapeHtml(loc.name)}</strong>
                            ${loc.short_label ? `<span class="text-xs text-muted">(${escapeHtml(loc.short_label)})</span>` : ''}
                            <span class="squadron-pill">${escapeHtml(loc.category)}</span>
                            ${homeBadge}
                        </div>
                        <div class="text-xs text-muted">${Number(loc.latitude).toFixed(4)}, ${Number(loc.longitude).toFixed(4)}</div>
                    </div>
                </div>
                <div class="flex-row gap-xs flex-shrink-0">
                    <button type="button" class="btn btn-sm btn-secondary" data-map-edit="${loc.id}">Edit</button>
                    <button type="button" class="btn btn-sm btn-danger" data-map-delete="${loc.id}">Delete</button>
                </div>
            </div>
        `;
    }).join('');
}

export async function loadMapLocationsAdmin() {
    try {
        const res = await apiFetch('api/map_locations.php?action=list');
        locationsCache = Array.isArray(res?.locations) ? res.locations : [];
        renderLocationsList();
    } catch (err) {
        Toast.show('Failed to load map locations: ' + err.message, 'error');
    }
}

export function refreshMapLocationsAdmin() {
    initDescQuill();
    initPickerMap();
    if (pickerMap) {
        setTimeout(() => pickerMap.invalidateSize(), 60);
    }
    loadMapLocationsAdmin();
}

export function initMapLocationsAdmin() {
    if (initialized) return;
    initialized = true;

    initDescQuill();
    initPickerMap();

    getEl('btn-map-loc-search')?.addEventListener('click', lookupPostcodeOrAddress);
    getEl('map-loc-search')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            lookupPostcodeOrAddress();
        }
    });

    const syncInputsToMap = () => {
        const lat = parseFloat(getEl('map-loc-lat')?.value);
        const lng = parseFloat(getEl('map-loc-lng')?.value);
        if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
            updateMarkerPosition(lat, lng, true);
        }
    };
    getEl('map-loc-lat')?.addEventListener('change', syncInputsToMap);
    getEl('map-loc-lng')?.addEventListener('change', syncInputsToMap);

    getEl('btn-cancel-map-loc')?.addEventListener('click', resetForm);

    getEl('btn-export-map-locations')?.addEventListener('click', async () => {
        try {
            await exportZipBundle('api/map_locations.php?action=export&format=zip', `map-locations-${getExportDateStamp()}.zip`);
            Toast.show('Map locations bundle exported', 'success');
        } catch (err) {
            Toast.show('Failed to export map locations: ' + err.message, 'error');
        }
    });

    getEl('btn-import-map-locations')?.addEventListener('click', () => {
        openDataImportDialog({
            type: 'map_locations',
            title: 'Import Map Locations',
            endpoint: 'api/map_locations.php?action=import',
            acceptBundles: true,
            onImported: loadMapLocationsAdmin
        });
    });
    getEl('map-loc-logo-file')?.addEventListener('change', (e) => {
        const nameEl = getEl('map-loc-logo-filename');
        if (nameEl) {
            nameEl.textContent = e.target.files?.[0]?.name || 'No file chosen';
        }
    });
    getEl('map-loc-filter-category')?.addEventListener('change', renderLocationsList);

    getEl('map-loc-list')?.addEventListener('click', async (e) => {
        const editBtn = e.target.closest('[data-map-edit]');
        if (editBtn) {
            const id = parseInt(editBtn.getAttribute('data-map-edit'), 10);
            const loc = locationsCache.find((l) => l.id === id);
            if (loc) populateForm(loc);
            return;
        }
        const delBtn = e.target.closest('[data-map-delete]');
        if (delBtn) {
            const id = parseInt(delBtn.getAttribute('data-map-delete'), 10);
            if (!confirm('Delete this map location?')) return;
            try {
                await apiFetch('api/map_locations.php?action=delete', 'POST', { id });
                Toast.show('Location deleted', 'success');
                if (parseInt(getEl('map-loc-id')?.value || '0', 10) === id) {
                    resetForm();
                }
                await loadMapLocationsAdmin();
            } catch (err) {
                Toast.show(err.message, 'error');
            }
        }
    });

    getEl('map-loc-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const formData = new FormData();
        const id = getEl('map-loc-id')?.value;
        if (id) formData.append('id', id);
        formData.append('name', getEl('map-loc-name')?.value.trim() || '');
        formData.append('short_label', getEl('map-loc-short-label')?.value.trim() || '');
        formData.append('category', getEl('map-loc-category')?.value || 'Squadron');
        formData.append('latitude', getEl('map-loc-lat')?.value || '');
        formData.append('longitude', getEl('map-loc-lng')?.value || '');
        formData.append('is_home', getEl('map-loc-is-home')?.checked ? '1' : '0');
        formData.append('sort_order', getEl('map-loc-sort-order')?.value || '0');
        formData.append('existing_logo_url', getEl('map-loc-existing-logo')?.value || '');
        formData.append('description', getDescHtml());

        const fileInput = getEl('map-loc-logo-file');
        if (fileInput?.files?.[0]) {
            formData.append('logo_file', fileInput.files[0]);
        }

        try {
            await apiFetch('api/map_locations.php?action=save', 'POST', formData);
            Toast.show('Map location saved', 'success');
            resetForm();
            await loadMapLocationsAdmin();
        } catch (err) {
            Toast.show('Failed to save location: ' + err.message, 'error');
        }
    });
}
