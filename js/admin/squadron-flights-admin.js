// js/admin/squadron-flights-admin.js
import { apiFetch } from '../api.js';
import { Toast } from '../components/Toast.js';
import { escapeHtml } from '../utils/sanitize.js';
import {
    downloadJsonFile,
    getExportDateStamp,
    openDataImportDialog
} from '../utils/data-transfer.js';

let initialized = false;
let flightsCache = [];
let ncoOptions = [];

const POSITION_LABELS = {
    top: 'Top (Full Width)',
    left: 'Left Column',
    right: 'Right Column',
    bottom: 'Bottom (Full Width)'
};

function getEl(id) {
    return document.getElementById(id);
}

function resetFlightForm() {
    getEl('flight-edit-id').value = '';
    getEl('flight-edit-name').value = '';
    getEl('flight-edit-position').value = 'left';
    getEl('flight-edit-accent').value = 'deep-blue';
    getEl('flight-edit-order').value = '0';
    getEl('flight-form-title').textContent = 'Add Flight / Group';
    getEl('btn-cancel-flight-edit')?.classList.add('hidden');
}

function populateFlightForm(flight) {
    if (!flight) return;
    getEl('flight-edit-id').value = String(flight.id);
    getEl('flight-edit-name').value = flight.name || '';
    getEl('flight-edit-position').value = flight.position || 'left';
    getEl('flight-edit-accent').value = flight.accent_color || 'deep-blue';
    getEl('flight-edit-order').value = String(flight.sort_order ?? 0);
    getEl('flight-form-title').textContent = `Edit Flight: ${flight.name}`;
    getEl('btn-cancel-flight-edit')?.classList.remove('hidden');
}

function renderFlightsAdmin() {
    const container = getEl('flights-admin-cards');
    if (!container) return;

    if (flightsCache.length === 0) {
        container.innerHTML = '<p class="text-muted text-sm m-0">No flights configured yet. Add a flight or run <code>scripts/seed-dummy-flights.php</code>.</p>';
        return;
    }

    const ncoQuickOptions = `<option value="">Quick-fill NCO...</option>` + ncoOptions.map(
        (n, idx) => `<option value="${idx}">${escapeHtml(n.rank)} ${escapeHtml(n.name)}</option>`
    ).join('');

    container.innerHTML = flightsCache.map((flight) => {
        const otherFlights = flightsCache.filter((other) => other.id !== flight.id);
        const moveSelectHtml = (memberId) => {
            if (otherFlights.length === 0) return '';
            return `<select class="m-0 w-auto text-xs" data-flight-move="${memberId}" title="Move to another flight">
                <option value="">Move to...</option>
                ${otherFlights.map((o) => `<option value="${o.id}">${escapeHtml(o.name)}</option>`).join('')}
            </select>`;
        };

        const ncosHtml = (flight.ncos || []).length === 0
            ? '<p class="text-xs text-muted m-0">No NCOs assigned.</p>'
            : flight.ncos.map((m) => `
                <div class="flight-admin-member-row">
                    <span><strong>${escapeHtml(m.rank)}</strong> ${escapeHtml(m.display_name)}${m.role_label ? ` <em class="text-muted">(${escapeHtml(m.role_label)})</em>` : ''}</span>
                    <div class="flex-row gap-xs">
                        ${moveSelectHtml(m.id)}
                        <button type="button" class="btn btn-sm btn-danger" data-member-delete="${m.id}">&times;</button>
                    </div>
                </div>
            `).join('');

        const cadetsHtml = (flight.cadets || []).length === 0
            ? '<p class="text-xs text-muted m-0">No cadets assigned.</p>'
            : flight.cadets.map((m) => `
                <div class="flight-admin-member-row">
                    <span>${escapeHtml(m.rank)} ${escapeHtml(m.display_name)}</span>
                    <div class="flex-row gap-xs">
                        ${moveSelectHtml(m.id)}
                        <button type="button" class="btn btn-sm btn-danger" data-member-delete="${m.id}">&times;</button>
                    </div>
                </div>
            `).join('');

        const accent = ['gold', 'deep-blue', 'light-blue', 'red'].includes(flight.accent_color)
            ? flight.accent_color
            : 'deep-blue';

        return `
            <section class="flight-admin-card flight-admin-card--${escapeHtml(accent)}" data-flight-card="${flight.id}">
                <div class="flight-admin-card-head">
                    <div class="flex-row align-center gap-xs flex-wrap">
                        <h3 class="m-0">${escapeHtml(flight.name)}</h3>
                        <span class="squadron-pill">${escapeHtml(POSITION_LABELS[flight.position] || flight.position)}</span>
                        <span class="text-xs text-muted">${flight.ncos.length} NCOs &middot; ${flight.cadets.length} Cadets</span>
                    </div>
                    <div class="flex-row gap-xs">
                        <button type="button" class="btn btn-sm btn-secondary m-0" data-flight-edit="${flight.id}">Edit</button>
                        <button type="button" class="btn btn-sm btn-danger m-0" data-flight-delete="${flight.id}">Delete</button>
                    </div>
                </div>

                <div class="flight-admin-card-body">
                    <div class="flight-admin-columns">
                        <div class="flight-admin-section">
                            <h4 class="m-0 mb-xs text-sm">Flight NCOs</h4>
                            <div class="flex-col gap-xs mb-sm">${ncosHtml}</div>
                            <form class="flight-add-member-form flex-col gap-xs" data-add-member="${flight.id}" data-member-type="nco">
                                <select class="m-0" data-nco-quickfill>
                                    ${ncoQuickOptions}
                                </select>
                                <div class="admin-form-grid admin-form-grid--nco-add">
                                    <select name="rank">
                                        <option value="CWO">CWO</option>
                                        <option value="FS">FS</option>
                                        <option value="Sgt" selected>Sgt</option>
                                        <option value="Cpl">Cpl</option>
                                    </select>
                                    <input type="text" name="display_name" required placeholder="I. Surname">
                                    <input type="text" name="role_label" placeholder="Role (optional)">
                                    <button type="submit" class="btn btn-sm btn-primary w-auto">Add NCO</button>
                                </div>
                            </form>
                        </div>

                        <div class="flight-admin-section">
                            <h4 class="m-0 mb-xs text-sm">Cadets</h4>
                            <div class="flight-admin-cadets-scroll flex-col gap-xs mb-sm">${cadetsHtml}</div>
                            <form class="flight-add-member-form" data-add-member="${flight.id}" data-member-type="cadet">
                                <div class="admin-form-grid admin-form-grid--search">
                                    <input type="text" name="display_name" required placeholder="Add cadet (e.g. A. Smith)">
                                    <button type="submit" class="btn btn-sm btn-primary w-auto">Add Cadet</button>
                                </div>
                            </form>
                            <details class="mt-xs">
                                <summary class="text-xs font-bold cursor-pointer">Bulk Paste Cadets</summary>
                                <form class="flex-col gap-xs mt-xs" data-bulk-cadets="${flight.id}">
                                    <textarea name="names_text" rows="3" class="m-0" placeholder="One cadet per line (e.g. Alice Smith or A. Smith)"></textarea>
                                    <button type="submit" class="btn btn-sm btn-secondary w-auto m-0">Add All</button>
                                </form>
                            </details>
                        </div>
                    </div>
                </div>
            </section>
        `;
    }).join('');
}

export async function loadFlightsAdmin() {
    try {
        const [flightsRes, ncosRes] = await Promise.all([
            apiFetch('api/flights.php?action=list'),
            apiFetch('api/ncos.php').catch(() => [])
        ]);
        flightsCache = Array.isArray(flightsRes?.flights) ? flightsRes.flights : [];
        ncoOptions = Array.isArray(ncosRes) ? ncosRes : [];
        renderFlightsAdmin();
    } catch (err) {
        Toast.show('Failed to load flights: ' + err.message, 'error');
    }
}

export function refreshFlightsAdmin() {
    loadFlightsAdmin();
}

export function initFlightsAdmin() {
    if (initialized) return;
    initialized = true;

    getEl('btn-cancel-flight-edit')?.addEventListener('click', resetFlightForm);

    getEl('btn-export-flights')?.addEventListener('click', async () => {
        try {
            const res = await apiFetch('api/flights.php?action=export');
            downloadJsonFile(res, `flights-${getExportDateStamp()}.json`);
            Toast.show('Flights exported', 'success');
        } catch (err) {
            Toast.show('Failed to export flights: ' + err.message, 'error');
        }
    });

    getEl('btn-import-flights')?.addEventListener('click', () => {
        openDataImportDialog({
            type: 'flights',
            title: 'Import Flight Lists',
            endpoint: 'api/flights.php?action=import',
            onImported: loadFlightsAdmin
        });
    });

    getEl('flight-edit-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = getEl('flight-edit-id')?.value || '';
        const payload = {
            id: id ? parseInt(id, 10) : undefined,
            name: getEl('flight-edit-name')?.value.trim() || '',
            position: getEl('flight-edit-position')?.value || 'left',
            accent_color: getEl('flight-edit-accent')?.value || 'deep-blue',
            sort_order: parseInt(getEl('flight-edit-order')?.value || '0', 10) || 0
        };
        try {
            await apiFetch('api/flights.php?action=save_flight', 'POST', payload);
            Toast.show('Flight saved', 'success');
            resetFlightForm();
            await loadFlightsAdmin();
        } catch (err) {
            Toast.show('Failed to save flight: ' + err.message, 'error');
        }
    });

    const cardsEl = getEl('flights-admin-cards');
    cardsEl?.addEventListener('click', async (e) => {
        const editBtn = e.target.closest('[data-flight-edit]');
        if (editBtn) {
            const id = parseInt(editBtn.getAttribute('data-flight-edit'), 10);
            const f = flightsCache.find((item) => item.id === id);
            if (f) populateFlightForm(f);
            return;
        }
        const delFlightBtn = e.target.closest('[data-flight-delete]');
        if (delFlightBtn) {
            const id = parseInt(delFlightBtn.getAttribute('data-flight-delete'), 10);
            if (!confirm('Delete this flight and all its members?')) return;
            try {
                await apiFetch('api/flights.php?action=delete_flight', 'POST', { id });
                Toast.show('Flight deleted', 'success');
                await loadFlightsAdmin();
            } catch (err) {
                Toast.show(err.message, 'error');
            }
            return;
        }
        const delMemberBtn = e.target.closest('[data-member-delete]');
        if (delMemberBtn) {
            const id = parseInt(delMemberBtn.getAttribute('data-member-delete'), 10);
            try {
                await apiFetch('api/flights.php?action=delete_member', 'POST', { id });
                await loadFlightsAdmin();
            } catch (err) {
                Toast.show(err.message, 'error');
            }
        }
    });

    cardsEl?.addEventListener('change', async (e) => {
        if (e.target.hasAttribute('data-nco-quickfill')) {
            const idx = parseInt(e.target.value, 10);
            const nco = ncoOptions[idx];
            const form = e.target.closest('form');
            if (nco && form) {
                const rankSel = form.querySelector('[name="rank"]');
                const nameIn = form.querySelector('[name="display_name"]');
                if (rankSel) rankSel.value = nco.rank || 'Sgt';
                if (nameIn) nameIn.value = nco.name || '';
            }
            e.target.value = '';
            return;
        }
        const moveMemberId = e.target.getAttribute('data-flight-move');
        if (moveMemberId && e.target.value) {
            try {
                await apiFetch('api/flights.php?action=move_member', 'POST', {
                    id: parseInt(moveMemberId, 10),
                    flight_id: parseInt(e.target.value, 10)
                });
                Toast.show('Member moved', 'success');
                await loadFlightsAdmin();
            } catch (err) {
                Toast.show(err.message, 'error');
            }
        }
    });

    cardsEl?.addEventListener('submit', async (e) => {
        const addForm = e.target.closest('[data-add-member]');
        if (addForm) {
            e.preventDefault();
            const flightId = parseInt(addForm.getAttribute('data-add-member'), 10);
            const memberType = addForm.getAttribute('data-member-type') || 'cadet';
            const rank = addForm.querySelector('[name="rank"]')?.value || 'Cdt';
            const displayName = addForm.querySelector('[name="display_name"]')?.value.trim() || '';
            const roleLabel = addForm.querySelector('[name="role_label"]')?.value.trim() || '';
            try {
                await apiFetch('api/flights.php?action=save_member', 'POST', {
                    flight_id: flightId,
                    member_type: memberType,
                    rank,
                    display_name: displayName,
                    role_label: roleLabel
                });
                await loadFlightsAdmin();
            } catch (err) {
                Toast.show(err.message, 'error');
            }
            return;
        }

        const bulkForm = e.target.closest('[data-bulk-cadets]');
        if (bulkForm) {
            e.preventDefault();
            const flightId = parseInt(bulkForm.getAttribute('data-bulk-cadets'), 10);
            const namesText = bulkForm.querySelector('[name="names_text"]')?.value || '';
            try {
                const res = await apiFetch('api/flights.php?action=bulk_add_members', 'POST', {
                    flight_id: flightId,
                    names_text: namesText
                });
                Toast.show(`Added ${res?.added ?? 0} cadets`, 'success');
                await loadFlightsAdmin();
            } catch (err) {
                Toast.show(err.message, 'error');
            }
        }
    });
}
