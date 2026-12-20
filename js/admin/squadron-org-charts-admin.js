// js/admin/squadron-org-charts-admin.js
import { apiFetch } from '../api.js';
import { Toast } from '../components/Toast.js';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize.js';
import {
    exportZipBundle,
    getExportDateStamp,
    openDataImportDialog,
    slugifyFilename
} from '../utils/data-transfer.js';

let initialized = false;
let chartsCache = [];
let personnelOptions = [];
let editingState = {
    id: 0,
    name: '',
    subtitle: '',
    tiers: []
};

function getEl(id) {
    return document.getElementById(id);
}

function createEmptyMember(overrides = {}) {
    return {
        rank: overrides.rank || '',
        name: overrides.name || '',
        role: overrides.role || '',
        group: overrides.group || '',
        photoUrl: overrides.photoUrl || ''
    };
}

function createEmptyTier(title = '', accent = 'deep-blue') {
    return {
        title,
        accent,
        members: [createEmptyMember()]
    };
}

function showListView() {
    getEl('org-charts-list-view')?.classList.remove('hidden');
    getEl('org-chart-editor-view')?.classList.add('hidden');
}

function showEditorView() {
    getEl('org-charts-list-view')?.classList.add('hidden');
    getEl('org-chart-editor-view')?.classList.remove('hidden');
}

function setDirty(dirty) {
    const statusEl = getEl('org-chart-save-status');
    if (!statusEl) return;
    statusEl.classList.toggle('hidden', !dirty);
}

function resetEditor() {
    editingState = {
        id: 0,
        name: '',
        subtitle: '',
        tiers: [createEmptyTier('Command', 'gold')]
    };
    if (getEl('org-chart-form-title')) getEl('org-chart-form-title').textContent = 'Create Org Chart';
    if (getEl('org-chart-name')) getEl('org-chart-name').value = '';
    if (getEl('org-chart-subtitle')) getEl('org-chart-subtitle').value = '';
    setDirty(false);
    renderTiersEditor();
}

function loadChartIntoEditor(chart, asDuplicate = false) {
    editingState = {
        id: asDuplicate ? 0 : chart.id,
        name: asDuplicate ? `${chart.name} (Copy)` : (chart.name || ''),
        subtitle: chart.subtitle || '',
        tiers: Array.isArray(chart.tiers) && chart.tiers.length > 0
            ? JSON.parse(JSON.stringify(chart.tiers))
            : [createEmptyTier('Command', 'gold')]
    };
    getEl('org-chart-form-title').textContent = asDuplicate ? 'Duplicate Org Chart' : `Edit: ${chart.name}`;
    getEl('org-chart-name').value = editingState.name;
    getEl('org-chart-subtitle').value = editingState.subtitle;
    setDirty(asDuplicate);
    renderTiersEditor();
    showEditorView();
}

function renderTiersEditor() {
    const container = getEl('org-tiers-editor');
    if (!container) return;

    const quickFillOptions = personnelOptions.length > 0
        ? `<option value="">Quick-fill from Staff / NCOs...</option>` +
          personnelOptions.map((p, idx) => `<option value="${idx}">${escapeHtml(p.rank)} ${escapeHtml(p.name)} (${escapeHtml(p.source)})</option>`).join('')
        : `<option value="">No Staff / NCOs loaded</option>`;

    container.innerHTML = editingState.tiers.map((tier, tIdx) => {
        const membersHtml = (tier.members || []).map((m, mIdx) => {
            const safePhoto = m.photoUrl ? sanitizeUrl(m.photoUrl) : '';
            const photoPreview = safePhoto
                ? `<img src="${escapeHtml(safePhoto)}" alt="" class="squadron-loc-thumb">`
                : `<span class="squadron-loc-thumb-fallback">${escapeHtml((m.rank || 'ID').slice(0, 4))}</span>`;
            return `
                <div class="org-editor-member" data-tier="${tIdx}" data-member="${mIdx}">
                    <div class="org-editor-member-fields">
                        <input type="text" list="org-rank-datalist" class="m-0" data-org-field="rank" value="${escapeHtml(m.rank)}" placeholder="Rank">
                        <input type="text" class="m-0" data-org-field="name" value="${escapeHtml(m.name)}" placeholder="Name (e.g. J. Smith)">
                        <input type="text" class="m-0" data-org-field="role" value="${escapeHtml(m.role)}" placeholder="Role / Appointment">
                        <input type="text" class="m-0" data-org-field="group" value="${escapeHtml(m.group)}" placeholder="Group (optional)">
                    </div>
                    <div class="org-editor-member-actions">
                        ${photoPreview}
                        <label class="btn btn-sm btn-secondary m-0" title="Upload portrait">
                            Photo
                            <input type="file" accept="image/*" class="hidden" data-org-photo-upload="${tIdx}:${mIdx}">
                        </label>
                        ${safePhoto ? `<button type="button" class="btn btn-sm btn-secondary" data-org-action="clearPhoto" data-tier="${tIdx}" data-member="${mIdx}">Clear</button>` : ''}
                        <button type="button" class="btn btn-sm btn-secondary" data-org-action="moveMemberUp" data-tier="${tIdx}" data-member="${mIdx}" title="Move Up">&uarr;</button>
                        <button type="button" class="btn btn-sm btn-secondary" data-org-action="moveMemberDown" data-tier="${tIdx}" data-member="${mIdx}" title="Move Down">&darr;</button>
                        <button type="button" class="btn btn-sm btn-danger" data-org-action="removeMember" data-tier="${tIdx}" data-member="${mIdx}" title="Remove">&times;</button>
                    </div>
                </div>
            `;
        }).join('');

        return `
            <div class="org-editor-tier" data-tier="${tIdx}">
                <div class="org-editor-tier-head">
                    <input type="text" class="m-0 flex-1" data-tier-field="title" data-tier="${tIdx}" value="${escapeHtml(tier.title)}" placeholder="Tier Heading (optional, e.g. Executive)">
                    <select class="m-0 w-auto" data-tier-field="accent" data-tier="${tIdx}">
                        <option value="gold" ${tier.accent === 'gold' ? 'selected' : ''}>Gold</option>
                        <option value="deep-blue" ${tier.accent === 'deep-blue' ? 'selected' : ''}>Deep Blue</option>
                        <option value="light-blue" ${tier.accent === 'light-blue' ? 'selected' : ''}>Light Blue</option>
                        <option value="red" ${tier.accent === 'red' ? 'selected' : ''}>Red</option>
                    </select>
                    <button type="button" class="btn btn-sm btn-secondary" data-org-action="moveTierUp" data-tier="${tIdx}" title="Move Tier Up">&uarr;</button>
                    <button type="button" class="btn btn-sm btn-secondary" data-org-action="moveTierDown" data-tier="${tIdx}" title="Move Tier Down">&darr;</button>
                    <button type="button" class="btn btn-sm btn-danger" data-org-action="removeTier" data-tier="${tIdx}" title="Delete Tier">Delete Tier</button>
                </div>
                <div class="org-editor-members-wrap">
                    <div class="org-editor-members-label">Staff / Members in this Tier</div>
                    <div class="org-editor-members-list">
                        ${membersHtml}
                    </div>
                    <div class="flex-row justify-between align-center gap-xs flex-wrap mt-xs">
                        <div class="flex-row align-center gap-xs flex-wrap">
                            <button type="button" class="btn btn-sm btn-secondary w-auto m-0" data-org-action="addMember" data-tier="${tIdx}">+ Add Person</button>
                            <select class="m-0 w-auto" data-org-quickfill="${tIdx}">${quickFillOptions}</select>
                        </div>
                        <button type="button" class="btn btn-sm btn-primary w-auto m-0" data-org-action="saveTier" data-tier="${tIdx}">
                            <span class="material-symbols-outlined">save</span> Save Tier
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function renderChartsList() {
    const listEl = getEl('org-charts-list');
    if (!listEl) return;
    if (chartsCache.length === 0) {
        listEl.innerHTML = '<p class="text-muted text-sm m-0">No org charts created yet.</p>';
        return;
    }

    listEl.innerHTML = chartsCache.map((chart) => {
        const tierCount = Array.isArray(chart.tiers) ? chart.tiers.length : 0;
        const memberCount = (chart.tiers || []).reduce((sum, t) => sum + (t.members?.length || 0), 0);
        return `
            <div class="set-item squadron-loc-row">
                <div class="min-w-0">
                    <strong>${escapeHtml(chart.name)}</strong>
                    ${chart.subtitle ? `<div class="text-xs text-muted">${escapeHtml(chart.subtitle)}</div>` : ''}
                    <div class="text-xs text-muted">${tierCount} tier${tierCount === 1 ? '' : 's'} &middot; ${memberCount} ${memberCount === 1 ? 'person' : 'people'}</div>
                </div>
                <div class="flex-row gap-xs flex-shrink-0 flex-wrap">
                    <button type="button" class="btn btn-sm btn-secondary" data-chart-edit="${chart.id}">Edit</button>
                    <button type="button" class="btn btn-sm btn-secondary" data-chart-export="${chart.id}">Export</button>
                    <button type="button" class="btn btn-sm btn-secondary" data-chart-duplicate="${chart.id}">Duplicate</button>
                    <button type="button" class="btn btn-sm btn-danger" data-chart-delete="${chart.id}">Delete</button>
                </div>
            </div>
        `;
    }).join('');
}

async function loadPersonnelQuickFill() {
    try {
        const [cfgRes, ncosRes] = await Promise.allSettled([
            apiFetch('api/programme.php?action=config'),
            apiFetch('api/ncos.php')
        ]);
        const list = [];
        if (cfgRes.status === 'fulfilled' && Array.isArray(cfgRes.value?.staff)) {
            cfgRes.value.staff.forEach((s) => {
                list.push({ rank: s.rank || '', name: s.name || '', source: 'Staff' });
            });
        }
        if (ncosRes.status === 'fulfilled' && Array.isArray(ncosRes.value)) {
            ncosRes.value.forEach((n) => {
                list.push({ rank: n.rank || '', name: n.name || '', source: 'NCO' });
            });
        }
        personnelOptions = list;
    } catch (e) {
        personnelOptions = [];
    }
}

export async function loadOrgChartsAdmin() {
    try {
        const [chartsRes] = await Promise.all([
            apiFetch('api/org_charts.php?action=list'),
            loadPersonnelQuickFill()
        ]);
        chartsCache = Array.isArray(chartsRes?.charts) ? chartsRes.charts : [];
        renderChartsList();
        renderTiersEditor();
    } catch (err) {
        Toast.show('Failed to load org charts: ' + err.message, 'error');
    }
}

export function refreshOrgChartsAdmin() {
    showListView();
    loadOrgChartsAdmin();
}

async function saveCurrentOrgChart({ stayInEditor = true, message = 'Org chart saved' } = {}) {
    const name = getEl('org-chart-name')?.value.trim() || '';
    if (!name) {
        Toast.show('Please enter an org chart name first', 'error');
        getEl('org-chart-name')?.focus();
        return false;
    }

    const payload = {
        id: editingState.id || undefined,
        name,
        subtitle: getEl('org-chart-subtitle')?.value.trim() || '',
        tiers: editingState.tiers
    };

    try {
        const res = await apiFetch('api/org_charts.php?action=save', 'POST', payload);
        if (res?.id) {
            editingState.id = Number(res.id);
        }
        editingState.name = name;
        editingState.subtitle = payload.subtitle;
        if (getEl('org-chart-form-title')) {
            getEl('org-chart-form-title').textContent = `Edit: ${name}`;
        }
        setDirty(false);
        Toast.show(message, 'success');

        const chartsRes = await apiFetch('api/org_charts.php?action=list').catch(() => null);
        if (Array.isArray(chartsRes?.charts)) {
            chartsCache = chartsRes.charts;
            renderChartsList();
        }
        if (!stayInEditor) {
            resetEditor();
            showListView();
        }
        return true;
    } catch (err) {
        Toast.show('Failed to save org chart: ' + err.message, 'error');
        return false;
    }
}

export function initOrgChartsAdmin() {
    if (initialized) return;
    initialized = true;
    resetEditor();
    showListView();

    getEl('org-chart-name')?.addEventListener('input', () => setDirty(true));
    getEl('org-chart-subtitle')?.addEventListener('input', () => setDirty(true));

    getEl('btn-new-org-chart')?.addEventListener('click', () => {
        resetEditor();
        showEditorView();
        getEl('org-chart-name')?.focus();
    });

    getEl('btn-export-all-org-charts')?.addEventListener('click', async () => {
        try {
            await exportZipBundle('api/org_charts.php?action=export&format=zip', `org-charts-${getExportDateStamp()}.zip`);
            Toast.show('Org charts bundle exported', 'success');
        } catch (err) {
            Toast.show('Failed to export org charts: ' + err.message, 'error');
        }
    });

    getEl('btn-import-org-charts')?.addEventListener('click', () => {
        openDataImportDialog({
            type: 'org_charts',
            title: 'Import Org Charts',
            endpoint: 'api/org_charts.php?action=import',
            allowAppend: true,
            acceptBundles: true,
            onImported: loadOrgChartsAdmin
        });
    });

    getEl('btn-back-org-charts')?.addEventListener('click', () => {
        resetEditor();
        showListView();
    });

    getEl('btn-add-org-tier')?.addEventListener('click', () => {
        editingState.tiers.push(createEmptyTier('', 'deep-blue'));
        setDirty(true);
        renderTiersEditor();
    });

    getEl('btn-cancel-org-chart')?.addEventListener('click', () => {
        resetEditor();
        showListView();
    });

    const tiersEl = getEl('org-tiers-editor');
    tiersEl?.addEventListener('input', (e) => {
        setDirty(true);
        const tierField = e.target.getAttribute('data-tier-field');
        if (tierField) {
            const tIdx = parseInt(e.target.getAttribute('data-tier'), 10);
            if (editingState.tiers[tIdx]) editingState.tiers[tIdx][tierField] = e.target.value;
            return;
        }
        const orgField = e.target.getAttribute('data-org-field');
        if (orgField) {
            const row = e.target.closest('.org-editor-member');
            const tIdx = parseInt(row?.getAttribute('data-tier'), 10);
            const mIdx = parseInt(row?.getAttribute('data-member'), 10);
            if (editingState.tiers[tIdx]?.members?.[mIdx]) {
                editingState.tiers[tIdx].members[mIdx][orgField] = e.target.value;
            }
        }
    });

    tiersEl?.addEventListener('change', async (e) => {
        const quickIdx = e.target.getAttribute('data-org-quickfill');
        if (quickIdx !== null) {
            const tIdx = parseInt(quickIdx, 10);
            const pIdx = parseInt(e.target.value, 10);
            const person = personnelOptions[pIdx];
            if (person && editingState.tiers[tIdx]) {
                editingState.tiers[tIdx].members.push(createEmptyMember({ rank: person.rank, name: person.name }));
                renderTiersEditor();
            }
            e.target.value = '';
            return;
        }

        const photoTarget = e.target.getAttribute('data-org-photo-upload');
        if (photoTarget && e.target.files?.[0]) {
            const [tStr, mStr] = photoTarget.split(':');
            const tIdx = parseInt(tStr, 10);
            const mIdx = parseInt(mStr, 10);
            const fd = new FormData();
            fd.append('portrait_file', e.target.files[0]);
            try {
                const res = await apiFetch('api/org_charts.php?action=upload_portrait', 'POST', fd);
                if (res?.url && editingState.tiers[tIdx]?.members?.[mIdx]) {
                    editingState.tiers[tIdx].members[mIdx].photoUrl = res.url;
                    renderTiersEditor();
                    Toast.show('Portrait uploaded', 'success');
                }
            } catch (err) {
                Toast.show('Portrait upload failed: ' + err.message, 'error');
            }
        }
    });

    tiersEl?.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-org-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-org-action');
        const tIdx = parseInt(btn.getAttribute('data-tier'), 10);
        const mIdx = parseInt(btn.getAttribute('data-member'), 10);
        const tiers = editingState.tiers;

        if (action === 'saveTier') {
            const tierTitle = tiers[tIdx]?.title?.trim();
            btn.disabled = true;
            await saveCurrentOrgChart({
                stayInEditor: true,
                message: tierTitle ? `Saved tier "${tierTitle}"` : `Saved tier ${tIdx + 1}`
            });
            btn.disabled = false;
            return;
        }

        if (action === 'addMember' && tiers[tIdx]) {
            tiers[tIdx].members.push(createEmptyMember());
        } else if (action === 'removeTier' && tiers.length > 1) {
            tiers.splice(tIdx, 1);
        } else if (action === 'moveTierUp' && tIdx > 0) {
            [tiers[tIdx - 1], tiers[tIdx]] = [tiers[tIdx], tiers[tIdx - 1]];
        } else if (action === 'moveTierDown' && tIdx < tiers.length - 1) {
            [tiers[tIdx + 1], tiers[tIdx]] = [tiers[tIdx], tiers[tIdx + 1]];
        } else if (action === 'removeMember' && tiers[tIdx]?.members) {
            tiers[tIdx].members.splice(mIdx, 1);
        } else if (action === 'moveMemberUp' && mIdx > 0) {
            const m = tiers[tIdx].members;
            [m[mIdx - 1], m[mIdx]] = [m[mIdx], m[mIdx - 1]];
        } else if (action === 'moveMemberDown' && tiers[tIdx]?.members && mIdx < tiers[tIdx].members.length - 1) {
            const m = tiers[tIdx].members;
            [m[mIdx + 1], m[mIdx]] = [m[mIdx], m[mIdx + 1]];
        } else if (action === 'clearPhoto' && tiers[tIdx]?.members?.[mIdx]) {
            tiers[tIdx].members[mIdx].photoUrl = '';
        }
        setDirty(true);
        renderTiersEditor();
    });

    getEl('org-charts-list')?.addEventListener('click', async (e) => {
        const editBtn = e.target.closest('[data-chart-edit]');
        if (editBtn) {
            const id = parseInt(editBtn.getAttribute('data-chart-edit'), 10);
            const chart = chartsCache.find((c) => c.id === id);
            if (chart) loadChartIntoEditor(chart, false);
            return;
        }
        const exportBtn = e.target.closest('[data-chart-export]');
        if (exportBtn) {
            const id = parseInt(exportBtn.getAttribute('data-chart-export'), 10);
            const chart = chartsCache.find((c) => c.id === id);
            try {
                const slug = slugifyFilename(chart?.name || 'org-chart');
                await exportZipBundle(
                    `api/org_charts.php?action=export&format=zip&id=${id}`,
                    `org-chart-${slug}-${getExportDateStamp()}.zip`
                );
                Toast.show('Org chart bundle exported', 'success');
            } catch (err) {
                Toast.show('Failed to export org chart: ' + err.message, 'error');
            }
            return;
        }
        const dupBtn = e.target.closest('[data-chart-duplicate]');
        if (dupBtn) {
            const id = parseInt(dupBtn.getAttribute('data-chart-duplicate'), 10);
            const chart = chartsCache.find((c) => c.id === id);
            if (chart) loadChartIntoEditor(chart, true);
            return;
        }
        const delBtn = e.target.closest('[data-chart-delete]');
        if (delBtn) {
            const id = parseInt(delBtn.getAttribute('data-chart-delete'), 10);
            if (!confirm('Delete this org chart?')) return;
            try {
                await apiFetch('api/org_charts.php?action=delete', 'POST', { id });
                Toast.show('Org chart deleted', 'success');
                if (editingState.id === id) resetEditor();
                await loadOrgChartsAdmin();
            } catch (err) {
                Toast.show(err.message, 'error');
            }
        }
    });

    getEl('org-chart-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        await saveCurrentOrgChart({ stayInEditor: true, message: 'Org chart saved' });
    });
}
