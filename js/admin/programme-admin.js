// js/admin/programme-admin.js
import { apiFetch } from '../api.js';
import { Toast } from '../components/Toast.js';
import { escapeHtml } from '../utils/sanitize.js';
import {
    DEFAULT_STAFF_RANKS,
    formatPersonnelName,
    renderEditableTextButton,
    bindEditableTextButton,
    createProgrammeRenameDialog,
    PersonnelManager
} from '../utils/programme-settings-editor.js';
import { renderList, editableColorBinding } from './list-helpers.js';
import {
    downloadJsonFile,
    getExportDateStamp,
    openDataImportDialog
} from '../utils/data-transfer.js';

/**
 * Initializes the Programme Configuration admin tab (uniforms, activity types, classifications, parade nights, staff/NCOs).
 */
export function initProgrammeAdmin() {
    let progConfig = { uniforms: [], activity_types: [], classifications: [], parade_nights: [], ranks: [], staff: [] };

    const btnSave = document.getElementById('btn-save-programme');
    const renameDialog = createProgrammeRenameDialog({
        dialogEl: document.getElementById('programme-rename-dialog'),
        apiFetchFn: apiFetch
    });

    async function saveConfig() {
        await apiFetch('api/programme.php?action=config', 'POST', progConfig);
    }

    function showRenameSuccessToast(label, updateUpcoming, updatedNights) {
        if (updateUpcoming && updatedNights > 0) {
            const nightWord = updatedNights === 1 ? 'night' : 'nights';
            Toast.show(`Updated to "${label}" and updated ${updatedNights} upcoming parade ${nightWord}.`, 'success');
        } else {
            Toast.show(`Updated to "${label}".`, 'success');
        }
    }

    async function confirmAndApplyConfigRename({
        title,
        entityType,
        oldDisplay,
        newDisplay,
        oldRank = '',
        newRank = '',
        swatchColor = '',
        applyLocal,
        revertLocal,
        rerender
    }) {
        const { confirmed, updateUpcoming } = await renameDialog.confirmRename({
            title,
            entityType,
            oldDisplay,
            newDisplay,
            oldRank,
            newRank,
            swatchColor
        });

        if (!confirmed) return false;

        applyLocal();
        if (rerender) rerender();

        try {
            await saveConfig();
            let updatedNights = 0;
            if (updateUpcoming) {
                const prop = await apiFetch('api/programme.php?action=rename_references', 'POST', {
                    type: entityType,
                    old_value: oldDisplay,
                    new_value: newDisplay
                });
                updatedNights = Number(prop?.updated_nights || 0);
            }
            showRenameSuccessToast(newDisplay, updateUpcoming, updatedNights);
            return true;
        } catch (e) {
            console.error('Failed to save programme edit', e);
            revertLocal();
            if (rerender) rerender();
            return false;
        }
    }

    function renderUniforms() {
        renderList('uniforms-list', progConfig.uniforms, {
            renderInner: (u) => `
                <div class="edit-color color-swatch" style="background-color: ${escapeHtml(u.color)};"></div>
                ${renderEditableTextButton(u.name, {
                    className: 'edit-text',
                    title: 'Click to rename uniform',
                    ariaLabel: `Rename uniform ${u.name}`
                })}
            `,
            bindEvents: (div, u) => {
                bindEditableTextButton(div, '.edit-text', {
                    inputLabel: `Rename uniform ${u.name}`,
                    onCommit: async (newVal) => {
                        const oldName = u.name;
                        await confirmAndApplyConfigRename({
                            title: 'Rename Uniform',
                            entityType: 'uniform',
                            oldDisplay: oldName,
                            newDisplay: newVal,
                            swatchColor: u.color,
                            applyLocal: () => { u.name = newVal; },
                            revertLocal: () => { u.name = oldName; },
                            rerender: renderUniforms
                        });
                    }
                });
                editableColorBinding(div, '.edit-color', (newVal) => { u.color = newVal; renderUniforms(); });
            },
            onRemove: (i) => { progConfig.uniforms.splice(i, 1); renderUniforms(); },
            onReorder: (newArr) => { progConfig.uniforms = newArr; renderUniforms(); }
        });
    }

    document.getElementById('btn-add-uniform')?.addEventListener('click', () => {
        const name = document.getElementById('new-uniform-name').value.trim();
        const color = document.getElementById('new-uniform-color').value;
        if (name) {
            if (!progConfig.uniforms) progConfig.uniforms = [];
            progConfig.uniforms.push({ name, color });
            document.getElementById('new-uniform-name').value = '';
            renderUniforms();
        }
    });

    function renderActivityTypes() {
        renderList('activity-list', progConfig.activity_types, {
            renderInner: (a) => `
                <div class="edit-color color-swatch" style="background-color: ${escapeHtml(a.color)};"></div>
                ${renderEditableTextButton(a.name, {
                    className: 'edit-text',
                    title: 'Click to rename activity type',
                    ariaLabel: `Rename activity type ${a.name}`
                })}
            `,
            bindEvents: (div, a) => {
                bindEditableTextButton(div, '.edit-text', {
                    inputLabel: `Rename activity type ${a.name}`,
                    onCommit: async (newVal) => {
                        const oldName = a.name;
                        await confirmAndApplyConfigRename({
                            title: 'Rename Activity Type',
                            entityType: 'activity_type',
                            oldDisplay: oldName,
                            newDisplay: newVal,
                            swatchColor: a.color,
                            applyLocal: () => { a.name = newVal; },
                            revertLocal: () => { a.name = oldName; },
                            rerender: renderActivityTypes
                        });
                    }
                });
                editableColorBinding(div, '.edit-color', (newVal) => { a.color = newVal; renderActivityTypes(); });
            },
            onRemove: (i) => { progConfig.activity_types.splice(i, 1); renderActivityTypes(); },
            onReorder: (newArr) => { progConfig.activity_types = newArr; renderActivityTypes(); }
        });
    }

    document.getElementById('btn-add-activity')?.addEventListener('click', () => {
        const name = document.getElementById('new-activity-name').value.trim();
        const color = document.getElementById('new-activity-color').value;
        if (name) {
            if (!progConfig.activity_types) progConfig.activity_types = [];
            progConfig.activity_types.push({ name, color });
            document.getElementById('new-activity-name').value = '';
            renderActivityTypes();
        }
    });

    function renderClassifications() {
        renderList('classifications-list', progConfig.classifications, {
            renderInner: (c) => renderEditableTextButton(c, {
                className: 'edit-text',
                title: 'Click to rename classification',
                ariaLabel: `Rename classification ${c}`
            }),
            bindEvents: (div, c, i) => {
                bindEditableTextButton(div, '.edit-text', {
                    inputLabel: `Rename classification ${c}`,
                    onCommit: async (newVal) => {
                        const duplicate = progConfig.classifications.some((existing, idx) => idx !== i && existing === newVal);
                        if (duplicate) {
                            Toast.show(`Classification "${newVal}" already exists.`, 'error');
                            return;
                        }
                        const oldName = progConfig.classifications[i];
                        await confirmAndApplyConfigRename({
                            title: 'Rename Classification',
                            entityType: 'classification',
                            oldDisplay: oldName,
                            newDisplay: newVal,
                            applyLocal: () => { progConfig.classifications[i] = newVal; },
                            revertLocal: () => { progConfig.classifications[i] = oldName; },
                            rerender: renderClassifications
                        });
                    }
                });
            },
            onRemove: (i) => { progConfig.classifications.splice(i, 1); renderClassifications(); },
            onReorder: (newArr) => { progConfig.classifications = newArr; renderClassifications(); }
        });
    }

    document.getElementById('btn-add-classification')?.addEventListener('click', () => {
        const cls = document.getElementById('new-classification-name').value.trim();
        if (cls) {
            if (!progConfig.classifications) progConfig.classifications = [];
            progConfig.classifications.push(cls);
            document.getElementById('new-classification-name').value = '';
            renderClassifications();
        }
    });

    function renderParadeNights() {
        const container = document.getElementById('parade-nights-list');
        if (!container) return;
        container.innerHTML = '';
        container.style.display = 'flex';
        container.style.flexWrap = 'wrap';
        container.style.gap = 'var(--space-sm)';

        const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
        if (!progConfig.parade_nights) progConfig.parade_nights = [];

        days.forEach((day) => {
            const isActive = progConfig.parade_nights.includes(day);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn';
            btn.style.borderRadius = '50px';
            btn.style.padding = '0.5rem 1rem';
            btn.style.transition = 'all 0.2s ease';

            if (isActive) {
                btn.style.background = 'var(--color-primary)';
                btn.style.color = 'var(--raf-white)';
                btn.style.border = '1px solid var(--color-primary)';
            } else {
                btn.style.background = 'var(--color-surface-muted)';
                btn.style.color = 'var(--color-text)';
                btn.style.border = '1px solid var(--color-border)';
            }

            btn.innerHTML = `<span style="font-weight: 500;">${day}</span>`;

            btn.addEventListener('click', async () => {
                const previousDays = [...progConfig.parade_nights];
                if (progConfig.parade_nights.includes(day)) {
                    progConfig.parade_nights = progConfig.parade_nights.filter((d) => d !== day);
                } else {
                    progConfig.parade_nights.push(day);
                }

                progConfig.parade_nights.sort((a, b) => days.indexOf(a) - days.indexOf(b));
                renderParadeNights();

                try {
                    await saveConfig();
                } catch (e) {
                    progConfig.parade_nights = previousDays;
                    renderParadeNights();
                }
            });

            container.appendChild(btn);
        });
    }

    async function loadConfig() {
        try {
            const data = await apiFetch('api/programme.php?action=config');
            if (data) progConfig = data;
        } catch (e) {
            console.error('Failed to load programme config');
        }
        renderUniforms();
        renderActivityTypes();
        renderClassifications();
        renderParadeNights();

        new PersonnelManager({
            containerId: 'staff-manager-container',
            title: 'Manage Staff',
            ranks: (progConfig.ranks && progConfig.ranks.length > 0) ? progConfig.ranks : DEFAULT_STAFF_RANKS,
            renderListFn: renderList,
            loadFn: async () => progConfig.staff || [],
            addFn: async (name, rank) => {
                if (!progConfig.staff) progConfig.staff = [];
                progConfig.staff.push({ name, rank });
            },
            editFn: async (item, name, rank) => {
                const oldName = item.name;
                const oldRank = item.rank;
                const oldDisplay = formatPersonnelName(oldRank, oldName);
                const newDisplay = formatPersonnelName(rank, name);
                if (oldDisplay === newDisplay) return false;

                return confirmAndApplyConfigRename({
                    title: 'Update Staff Member',
                    entityType: 'staff',
                    oldDisplay,
                    newDisplay,
                    oldRank,
                    newRank: rank,
                    applyLocal: () => {
                        item.name = name;
                        item.rank = rank;
                    },
                    revertLocal: () => {
                        item.name = oldName;
                        item.rank = oldRank;
                    }
                });
            },
            deleteFn: async (item, i) => {
                progConfig.staff.splice(i, 1);
            },
            reorderFn: async (newArr) => {
                progConfig.staff = newArr;
            }
        });

        new PersonnelManager({
            containerId: 'nco-manager-container',
            title: 'Manage Duty NCOs',
            ranks: ['Cpl', 'Sgt', 'FS', 'CWO'],
            renderListFn: renderList,
            loadFn: async () => await apiFetch('api/ncos.php'),
            addFn: async (name, rank) => {
                await apiFetch('api/ncos.php', 'POST', { name, rank });
            },
            editFn: async (item, name, rank) => {
                const oldDisplay = formatPersonnelName(item.rank, item.name);
                const newDisplay = formatPersonnelName(rank, name);
                if (oldDisplay === newDisplay) return false;

                const { confirmed, updateUpcoming } = await renameDialog.confirmRename({
                    title: 'Update NCO',
                    entityType: 'nco',
                    oldDisplay,
                    newDisplay,
                    oldRank: item.rank,
                    newRank: rank
                });

                if (!confirmed) return false;

                const res = await apiFetch('api/ncos.php', 'PUT', {
                    id: item.id,
                    name,
                    rank,
                    update_upcoming: updateUpcoming
                });
                showRenameSuccessToast(newDisplay, updateUpcoming, Number(res?.updated_nights || 0));
                return true;
            },
            deleteFn: async (item) => {
                await apiFetch('api/ncos.php', 'DELETE', { id: item.id });
            },
            reorderFn: async (newArr) => {
                const orderedIds = newArr.map((nco) => nco.id);
                await apiFetch('api/ncos.php?action=reorder', 'POST', { ordered_ids: orderedIds });
            }
        });
    }

    document.getElementById('btn-export-programme')?.addEventListener('click', async () => {
        try {
            const res = await apiFetch('api/programme.php?action=export');
            downloadJsonFile(res, `programme-${getExportDateStamp()}.json`);
            Toast.show('Programme data exported', 'success');
        } catch (err) {
            Toast.show('Failed to export programme: ' + err.message, 'error');
        }
    });

    document.getElementById('btn-import-programme')?.addEventListener('click', () => {
        openDataImportDialog({
            type: 'programme',
            title: 'Import Programme Data',
            endpoint: 'api/programme.php?action=import',
            onImported: loadConfig
        });
    });

    btnSave?.addEventListener('click', async () => {
        const originalText = btnSave.innerHTML;
        btnSave.innerHTML = '<span class="material-symbols-outlined loading-spinner">autorenew</span> Saving...';
        btnSave.disabled = true;

        try {
            await saveConfig();
            btnSave.innerHTML = '<span class="material-symbols-outlined mr-sm">check</span> Saved!';
            btnSave.style.background = 'rgba(0, 200, 100, 0.6)';
            setTimeout(() => {
                btnSave.innerHTML = originalText;
                btnSave.style.background = '';
                btnSave.disabled = false;
            }, 2000);
        } catch (e) {
            console.error(e);
            btnSave.innerHTML = 'Error saving';
            setTimeout(() => {
                btnSave.innerHTML = originalText;
                btnSave.disabled = false;
            }, 2000);
        }
    });

    let programmeConfigLoaded = false;
    const ensureProgrammeConfigLoaded = () => {
        if (programmeConfigLoaded) return;
        const adminSection = document.getElementById('admin-section');
        if (adminSection && !adminSection.classList.contains('hidden')) {
            programmeConfigLoaded = true;
            loadConfig();
        }
    };

    window.addEventListener('admin:authenticated', ensureProgrammeConfigLoaded);
    ensureProgrammeConfigLoaded();
}
