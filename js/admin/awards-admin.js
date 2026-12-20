// js/admin/awards-admin.js
import { apiFetch } from '../api.js';
import { Toast } from '../components/Toast.js';
import { Pagination } from '../components/Pagination.js';
import { escapeHtml } from '../utils/sanitize.js';
import { openModal, bindModalBackdropClose } from '../utils/modal.js';
import { AWARD_CATEGORIES, getBadgeMeta } from '../utils/awards-catalogue.js';
import { parseDashyCsv, combineDashyCsvResults } from '../utils/dashy-csv-parser.js';

/**
 * Initializes the Cadet Awards admin tab (Dashy CSV import, manual entry, filters, pagination, clear dialog).
 */
export function createAwardsAdmin() {
    let awardsAdminInitialized = false;
    let allStoredAwards = [];
    let pendingImportRecords = [];
    let awardsCurrentPage = 1;
    const AWARDS_PAGE_SIZE = 20;

    const awardsPagination = document.getElementById('awards-admin-pagination')
        ? new Pagination('awards-admin-pagination', (page) => {
            awardsCurrentPage = page;
            renderAdminAwardsTable();
        })
        : null;

    function getAwardsFilterCutoff(timeline) {
        if (!timeline || timeline === 'all') return null;
        const months = timeline === '1m' ? 1 : (timeline === '3m' ? 3 : 6);
        const now = new Date();
        const totalMonths = now.getFullYear() * 12 + now.getMonth() - months;
        const y = Math.floor(totalMonths / 12);
        const m = (totalMonths % 12) + 1;
        const maxDay = new Date(y, m, 0).getDate();
        const d = Math.min(now.getDate(), maxDay);
        return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }

    function renderAdminAwardsTable() {
        const tbody = document.getElementById('awards-admin-tbody');
        const countEl = document.getElementById('awards-total-count');
        if (!tbody) return;

        const catVal = document.getElementById('awards-filter-category')?.value || 'all';
        const timeVal = document.getElementById('awards-filter-timeline')?.value || 'all';
        const srcVal = document.getElementById('awards-filter-source')?.value || 'all';
        const searchVal = (document.getElementById('awards-filter-search')?.value || '').trim().toLowerCase();
        const cutoff = getAwardsFilterCutoff(timeVal);

        const filtered = allStoredAwards.filter((a) => {
            if (catVal !== 'all' && a.category !== catVal) return false;
            if (srcVal !== 'all' && a.source !== srcVal) return false;
            if (cutoff && a.awarded_date < cutoff) return false;
            if (searchVal) {
                const hay = `${a.rank} ${a.display_name} ${a.category} ${a.level}`.toLowerCase();
                if (!hay.includes(searchVal)) return false;
            }
            return true;
        });

        if (countEl) countEl.textContent = String(filtered.length);

        const totalPages = Math.max(1, Math.ceil(filtered.length / AWARDS_PAGE_SIZE));
        if (awardsCurrentPage > totalPages) awardsCurrentPage = totalPages;
        const start = (awardsCurrentPage - 1) * AWARDS_PAGE_SIZE;
        const pageRows = filtered.slice(start, start + AWARDS_PAGE_SIZE);

        if (pageRows.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted p-sm">No matching awards found.</td></tr>';
        } else {
            tbody.innerHTML = pageRows.map((a) => {
                const badge = getBadgeMeta(a.category, a.level);
                const srcClass = a.source === 'manual' ? 'awards-source-pill awards-source-pill--manual' : 'awards-source-pill';
                return `
                    <tr>
                        <td>${badge.badgeUrl ? `<img src="${escapeHtml(badge.badgeUrl)}" alt="" class="admin-badge-thumb">` : '<span class="material-symbols-outlined">military_tech</span>'}</td>
                        <td><strong>${escapeHtml(a.rank)} ${escapeHtml(a.display_name)}</strong></td>
                        <td>${escapeHtml(a.category)}</td>
                        <td>${escapeHtml(a.level)}</td>
                        <td>${escapeHtml(a.awarded_date || '—')}</td>
                        <td><span class="${srcClass}">${escapeHtml(a.source)}</span></td>
                        <td class="center">
                            <button type="button" class="btn btn-remove" data-action="deleteAward" data-id="${escapeHtml(a.id)}" title="Delete Award" aria-label="Delete Award">
                                <span class="material-symbols-outlined">delete</span>
                            </button>
                        </td>
                    </tr>
                `;
            }).join('');
        }

        if (awardsPagination) {
            awardsPagination.render(awardsCurrentPage, totalPages);
        }
    }

    async function loadAdminAwards() {
        try {
            const data = await apiFetch('api/awards.php?action=list');
            allStoredAwards = Array.isArray(data?.awards) ? data.awards : [];
            const syncEl = document.getElementById('awards-sync-status');
            if (syncEl) {
                if (data?.last_imported_at) {
                    const dt = new Date(data.last_imported_at);
                    syncEl.textContent = `Last Dashy CSV sync: ${isNaN(dt.getTime()) ? data.last_imported_at : dt.toLocaleString()}`;
                } else {
                    syncEl.textContent = 'No Dashy CSV imported yet.';
                }
            }
            renderAdminAwardsTable();
        } catch (e) {
            console.error('Failed to load awards', e);
        }
    }

    function initAwardsAdmin() {
        if (awardsAdminInitialized) return;
        awardsAdminInitialized = true;

        const catSelect = document.getElementById('manual-award-category');
        const levelSelect = document.getElementById('manual-award-level');
        const customLevelInput = document.getElementById('manual-award-custom-level');
        const filterCat = document.getElementById('awards-filter-category');
        const dateInput = document.getElementById('manual-award-date');

        if (dateInput && !dateInput.value) {
            dateInput.value = new Date().toISOString().slice(0, 10);
        }

        function populateManualAwardLevels() {
            if (!catSelect || !levelSelect || !customLevelInput) return;
            const selected = catSelect.value;
            const catMeta = AWARD_CATEGORIES.find((c) => c.name === selected);
            if (catMeta) {
                levelSelect.classList.remove('hidden');
                customLevelInput.classList.add('hidden');
                customLevelInput.required = false;
                levelSelect.innerHTML = catMeta.levels
                    .map((l) => `<option value="${escapeHtml(l.label)}">${escapeHtml(l.shortLabel || l.label)}</option>`)
                    .join('');
            } else {
                levelSelect.classList.add('hidden');
                customLevelInput.classList.remove('hidden');
                customLevelInput.required = true;
            }
        }

        if (catSelect && filterCat) {
            const catOptions = AWARD_CATEGORIES.map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
            catSelect.innerHTML = `${catOptions}<option value="Special">Special / Other</option>`;
            filterCat.innerHTML = `<option value="all">All Categories</option>${catOptions}<option value="Special">Special / Other</option>`;
            populateManualAwardLevels();
        }

        catSelect?.addEventListener('change', populateManualAwardLevels);

        const dropzone = document.getElementById('awards-csv-dropzone');
        const csvInput = document.getElementById('awards-csv-input');
        const previewEl = document.getElementById('awards-import-preview');
        const summaryEl = document.getElementById('awards-import-summary');
        const previewTbody = document.getElementById('awards-preview-tbody');
        const confirmImportBtn = document.getElementById('btn-confirm-awards-import');
        const assumeDateWrap = document.getElementById('awards-assume-date-wrap');
        const assumeDateCheckbox = document.getElementById('awards-assume-date');

        let pendingImportMeta = {
            format: 'list',
            rosterKeys: [],
            rosterMeta: [],
            matrixCategories: [],
            undatedCount: 0
        };

        const resetPendingImport = () => {
            pendingImportRecords = [];
            pendingImportMeta = { format: 'list', rosterKeys: [], rosterMeta: [], matrixCategories: [], undatedCount: 0 };
            if (csvInput) csvInput.value = '';
            if (assumeDateWrap) assumeDateWrap.classList.add('hidden');
            previewEl?.classList.add('hidden');
        };

        const handleCsvFiles = async (fileList) => {
            const files = Array.from(fileList || []).filter((f) => f && f.name);
            if (files.length === 0) return;

            try {
                const texts = await Promise.all(files.map((f) => f.text()));
                const parsedList = texts.map((txt) => parseDashyCsv(txt));
                const combined = combineDashyCsvResults(parsedList);

                if (combined.errors.length > 0) {
                    Toast.show(combined.errors[0], 'error');
                    resetPendingImport();
                    if (confirmImportBtn) confirmImportBtn.disabled = true;
                    return;
                }

                pendingImportRecords = combined.records;
                pendingImportMeta = {
                    format: combined.stats.format || 'list',
                    rosterKeys: (combined.roster || []).map((r) => r.cadet_key),
                    rosterMeta: combined.roster || [],
                    matrixCategories: combined.matrixCategories || [],
                    undatedCount: combined.stats.undatedCount || 0
                };

                const canSubmit = combined.records.length > 0 || (pendingImportMeta.rosterKeys.length > 0 && pendingImportMeta.matrixCategories.length > 0);
                if (confirmImportBtn) confirmImportBtn.disabled = !canSubmit;
                if (!canSubmit) {
                    Toast.show('No active cadet award rows found in this CSV.', 'warning');
                }

                const formatLabel = combined.stats.format === 'combined'
                    ? 'Combined: PTS List + Matrix'
                    : (combined.stats.format === 'matrix' ? 'Cadet Matrix (smart sync)' : 'PTS Awards List (exact dates)');

                if (assumeDateWrap && assumeDateCheckbox) {
                    if ((combined.stats.undatedCount || 0) > 0) {
                        assumeDateWrap.classList.remove('hidden');
                        assumeDateCheckbox.checked = allStoredAwards.some((a) => a.source === 'dashy');
                    } else {
                        assumeDateWrap.classList.add('hidden');
                        assumeDateCheckbox.checked = false;
                    }
                }

                if (summaryEl) {
                    summaryEl.innerHTML = `
                        <span class="awards-stat-pill">${formatLabel}</span>
                        <span class="awards-stat-pill">${combined.stats.validCount} ready to import</span>
                        <span class="awards-stat-pill">${combined.stats.categories.length} categories</span>
                        ${combined.stats.skippedExpired ? `<span class="awards-stat-pill awards-stat-pill--warn">${combined.stats.skippedExpired} expired skipped</span>` : ''}
                        ${combined.stats.skippedNonCadet ? `<span class="awards-stat-pill awards-stat-pill--warn">${combined.stats.skippedNonCadet} non-cadet skipped</span>` : ''}
                        ${combined.stats.skippedInvalid ? `<span class="awards-stat-pill awards-stat-pill--warn">${combined.stats.skippedInvalid} invalid skipped</span>` : ''}
                        ${combined.stats.skippedExcluded ? `<span class="awards-stat-pill">${combined.stats.skippedExcluded} excluded</span>` : ''}
                    `;
                }
                if (previewTbody) {
                    previewTbody.innerHTML = combined.records.slice(0, 8).map((rec) => {
                        const badge = getBadgeMeta(rec.category, rec.level);
                        return `
                            <tr>
                                <td><strong>${escapeHtml(rec.rank)} ${escapeHtml(rec.display_name)}</strong></td>
                                <td>${escapeHtml(rec.category)}</td>
                                <td class="flex-row align-center gap-xs">
                                    ${badge.badgeUrl ? `<img src="${escapeHtml(badge.badgeUrl)}" alt="" class="admin-badge-thumb">` : ''}
                                    <span>${escapeHtml(rec.level)}</span>
                                </td>
                                <td>${escapeHtml(rec.awarded_date || '—')}</td>
                            </tr>
                        `;
                    }).join('');
                }
                previewEl?.classList.remove('hidden');
            } catch (err) {
                Toast.show(err?.message || 'Failed to read CSV file.', 'error');
            }
        };

        csvInput?.addEventListener('change', (e) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            if (files.length > 0) handleCsvFiles(files);
        });

        dropzone?.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropzone.classList.add('drag-over');
        });
        dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
        dropzone?.addEventListener('drop', (e) => {
            e.preventDefault();
            dropzone.classList.remove('drag-over');
            const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
            if (files.length > 0) handleCsvFiles(files);
        });

        document.getElementById('btn-cancel-awards-import')?.addEventListener('click', () => {
            resetPendingImport();
            if (confirmImportBtn) confirmImportBtn.disabled = false;
        });

        confirmImportBtn?.addEventListener('click', async () => {
            if (pendingImportRecords.length === 0 && pendingImportMeta.rosterKeys.length === 0) return;
            const mode = document.getElementById('awards-import-mode')?.value || 'sync_categories';
            const assumeDateForNew = Boolean(assumeDateCheckbox && !assumeDateWrap?.classList.contains('hidden') && assumeDateCheckbox.checked);
            try {
                const res = await apiFetch('api/awards.php?action=import', 'POST', {
                    mode,
                    format: pendingImportMeta.format,
                    roster_keys: pendingImportMeta.rosterKeys,
                    roster_meta: pendingImportMeta.rosterMeta,
                    matrix_categories: pendingImportMeta.matrixCategories,
                    assume_date_for_new: assumeDateForNew,
                    records: pendingImportRecords
                });
                const parts = [`Imported ${res.imported} awards`];
                if (res.deleted > 0) parts.push(`removed ${res.deleted} outdated`);
                if (res.assumed_dates > 0) parts.push(`dated ${res.assumed_dates} new`);
                Toast.show(`${parts.join(', ')}.`, 'success');
                resetPendingImport();
                await loadAdminAwards();
            } catch (e) {
                // apiFetch handles toast
            }
        });

        document.getElementById('manual-award-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const rank = document.getElementById('manual-award-rank')?.value || 'Cdt';
            const displayName = document.getElementById('manual-award-name')?.value.trim() || '';
            const category = catSelect?.value || 'Special';
            const level = category === 'Special'
                ? (customLevelInput?.value.trim() || '')
                : (levelSelect?.value || '');
            const awardedDate = dateInput?.value || '';

            if (!displayName || !level || !awardedDate) {
                Toast.show('Please fill in cadet name, award level, and date.', 'error');
                return;
            }

            try {
                await apiFetch('api/awards.php?action=create', 'POST', {
                    rank,
                    display_name: displayName,
                    category,
                    level,
                    awarded_date: awardedDate
                });
                Toast.show('Award added!', 'success');
                document.getElementById('manual-award-name').value = '';
                if (customLevelInput) customLevelInput.value = '';
                await loadAdminAwards();
            } catch (err) {
                // apiFetch handles toast
            }
        });

        ['awards-filter-category', 'awards-filter-timeline', 'awards-filter-source'].forEach((id) => {
            document.getElementById(id)?.addEventListener('change', () => {
                awardsCurrentPage = 1;
                renderAdminAwardsTable();
            });
        });
        document.getElementById('awards-filter-search')?.addEventListener('input', () => {
            awardsCurrentPage = 1;
            renderAdminAwardsTable();
        });

        const clearDialog = document.getElementById('awards-clear-dialog');
        bindModalBackdropClose(clearDialog);
        document.getElementById('btn-clear-dashy-awards')?.addEventListener('click', () => {
            openModal(clearDialog);
        });

        clearDialog?.addEventListener('close', async () => {
            const val = clearDialog.returnValue;
            clearDialog.returnValue = '';
            if (val === 'clear') {
                try {
                    const res = await apiFetch('api/awards.php?action=clear_dashy', 'POST');
                    Toast.show(`Cleared ${res.deleted} Dashy award record(s).`, 'success');
                    await loadAdminAwards();
                } catch (e) {
                    // apiFetch handles toast
                }
            }
        });

        document.getElementById('awards-admin-tbody')?.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-action="deleteAward"]');
            if (!btn) return;
            const id = btn.getAttribute('data-id');
            try {
                await apiFetch(`api/awards.php?action=delete&id=${encodeURIComponent(id)}`, 'DELETE');
                Toast.show('Award deleted.', 'success');
                await loadAdminAwards();
            } catch (err) {
                // apiFetch handles toast
            }
        });

        if (document.getElementById('tab-awards') && !document.getElementById('tab-awards').classList.contains('hidden')) {
            loadAdminAwards();
        }
    }

    return { initAwardsAdmin, loadAdminAwards };
}
