// js/utils/data-transfer.js
import { apiFetch } from '../api.js';
import { Toast } from '../components/Toast.js';
import { escapeHtml } from './sanitize.js';

const TYPE_LABELS = {
    org_charts: 'Org Charts',
    flights: 'Flight Lists',
    map_locations: 'Map Locations',
    programme: 'Programme Data'
};

let activeImportContext = null;
let parsedImportPayload = null;
let selectedBundleFile = null;

/**
 * Converts a string into a safe lowercase kebab-case filename slug.
 *
 * @param {string} value - Raw text such as a chart name.
 * @returns {string} URL/filename-safe slug, falling back to 'export'.
 */
export function slugifyFilename(value) {
    const slug = String(value ?? '')
        .toLowerCase()
        .replace(/&/g, 'and')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
    return slug || 'export';
}

/**
 * Returns a UTC YYYY-MM-DD stamp suitable for exported filenames.
 *
 * @param {Date} [date=new Date()] - Date instance to format.
 * @returns {string} ISO date string (YYYY-MM-DD).
 */
export function getExportDateStamp(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

/**
 * Triggers a browser download of a binary Blob payload.
 *
 * @param {Blob} blob - Binary payload to download.
 * @param {string} filename - Suggested download filename.
 */
export function downloadBlobFile(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

/**
 * Triggers a browser download of a JSON export payload.
 *
 * @param {Object} payload - JSON-serializable export object.
 * @param {string} filename - Suggested download filename.
 */
export function downloadJsonFile(payload, filename) {
    const jsonText = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json' });
    downloadBlobFile(blob, filename);
}

/**
 * Fetches a `.zip` export bundle from the backend using `apiFetch` and triggers a browser download.
 *
 * @param {string} endpoint - Export endpoint URL (with `format=zip`).
 * @param {string} fallbackFilename - Suggested filename if `Content-Disposition` is absent.
 * @returns {Promise<string>} Resolved download filename.
 */
export async function exportZipBundle(endpoint, fallbackFilename) {
    const { blob, contentDisposition } = await apiFetch(endpoint, 'GET', null, { responseType: 'blob' });
    let filename = fallbackFilename;
    const match = /filename="?([^";]+)"?/i.exec(contentDisposition || '');
    if (match && match[1]) {
        filename = match[1].trim();
    }
    downloadBlobFile(blob, filename);
    return filename;
}

/**
 * Validates a parsed JSON export envelope against the expected element type and builds preview summary lines.
 *
 * @param {any} parsed - Result of JSON.parse on the uploaded file (or preview payload from a ZIP bundle).
 * @param {string} expectedType - One of 'org_charts', 'flights', 'map_locations', 'programme'.
 * @param {{ bundledImages?: number }} [options={}] - Optional metadata such as bundled image count from ZIP preview.
 * @returns {{ ok: boolean, error?: string, summaryLines?: string[], meta?: Object }}
 */
export function validateAndSummarizeImport(parsed, expectedType, options = {}) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'Invalid file format: expected a JSON export object.' };
    }

    if (!parsed.type || typeof parsed.type !== 'string') {
        return { ok: false, error: 'Invalid export file: missing element type identifier.' };
    }

    if (parsed.type !== expectedType) {
        const actualLabel = TYPE_LABELS[parsed.type] || parsed.type;
        const expectedLabel = TYPE_LABELS[expectedType] || expectedType;
        return {
            ok: false,
            error: `This file contains ${actualLabel} ("${parsed.type}"), not ${expectedLabel} ("${expectedType}").`
        };
    }

    if (parsed.schema_version !== undefined) {
        const ver = Number(parsed.schema_version);
        if (!Number.isFinite(ver) || ver < 1 || ver > 1) {
            return { ok: false, error: `Unsupported export schema version: ${parsed.schema_version}.` };
        }
    }

    if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
        return { ok: false, error: 'Invalid export file: missing data payload.' };
    }

    const data = parsed.data;
    const summaryLines = [];

    if (expectedType === 'org_charts') {
        if (!Array.isArray(data.charts) || data.charts.length === 0) {
            return { ok: false, error: 'No org charts found in this export file.' };
        }
        const validCharts = data.charts.filter((c) => c && typeof c === 'object' && String(c.name || '').trim() !== '');
        if (validCharts.length === 0) {
            return { ok: false, error: 'No valid named org charts found in this export file.' };
        }
        let totalTiers = 0;
        let totalMembers = 0;
        validCharts.forEach((c) => {
            const tiers = Array.isArray(c.tiers) ? c.tiers : [];
            totalTiers += tiers.length;
            tiers.forEach((t) => {
                totalMembers += Array.isArray(t?.members) ? t.members.length : 0;
            });
        });
        const sampleNames = validCharts.slice(0, 5).map((c) => String(c.name).trim());
        const extraCount = validCharts.length - sampleNames.length;
        summaryLines.push(`${validCharts.length} org chart${validCharts.length === 1 ? '' : 's'} (${totalTiers} tier${totalTiers === 1 ? '' : 's'}, ${totalMembers} ${totalMembers === 1 ? 'person' : 'people'})`);
        summaryLines.push(`Charts: ${sampleNames.join(', ')}${extraCount > 0 ? `, +${extraCount} more` : ''}`);
        const bundledImages = Number(options?.bundledImages) || 0;
        if (bundledImages > 0) {
            summaryLines.push(`Bundled images: ${bundledImages} (will be imported automatically)`);
        }
        return {
            ok: true,
            summaryLines,
            meta: { chartCount: validCharts.length, totalTiers, totalMembers, names: sampleNames, bundledImages }
        };
    }

    if (expectedType === 'flights') {
        if (!Array.isArray(data.flights) || data.flights.length === 0) {
            return { ok: false, error: 'No flights found in this export file.' };
        }
        const validFlights = data.flights.filter((f) => f && typeof f === 'object' && String(f.name || '').trim() !== '');
        if (validFlights.length === 0) {
            return { ok: false, error: 'No valid named flights found in this export file.' };
        }
        let totalNcos = 0;
        let totalCadets = 0;
        validFlights.forEach((f) => {
            totalNcos += Array.isArray(f.ncos) ? f.ncos.length : 0;
            totalCadets += Array.isArray(f.cadets) ? f.cadets.length : 0;
        });
        const names = validFlights.slice(0, 6).map((f) => String(f.name).trim());
        const extraCount = validFlights.length - names.length;
        summaryLines.push(`${validFlights.length} flight${validFlights.length === 1 ? '' : 's'} (${totalNcos} NCO${totalNcos === 1 ? '' : 's'}, ${totalCadets} cadet${totalCadets === 1 ? '' : 's'})`);
        summaryLines.push(`Flights: ${names.join(', ')}${extraCount > 0 ? `, +${extraCount} more` : ''}`);
        return {
            ok: true,
            summaryLines,
            meta: { flightCount: validFlights.length, totalNcos, totalCadets, names }
        };
    }

    if (expectedType === 'map_locations') {
        if (!Array.isArray(data.locations) || data.locations.length === 0) {
            return { ok: false, error: 'No map locations found in this export file.' };
        }
        const validLocs = data.locations.filter((l) => l && typeof l === 'object' && String(l.name || '').trim() !== '');
        if (validLocs.length === 0) {
            return { ok: false, error: 'No valid named map locations found in this export file.' };
        }
        const catCounts = {};
        validLocs.forEach((l) => {
            const cat = String(l.category || 'Other').trim() || 'Other';
            catCounts[cat] = (catCounts[cat] || 0) + 1;
        });
        const catSummary = Object.entries(catCounts).map(([k, v]) => `${k}: ${v}`).join(', ');
        summaryLines.push(`${validLocs.length} map location${validLocs.length === 1 ? '' : 's'}`);
        summaryLines.push(`Categories: ${catSummary}`);
        const bundledImages = Number(options?.bundledImages) || 0;
        if (bundledImages > 0) {
            summaryLines.push(`Bundled images: ${bundledImages} (will be imported automatically)`);
        }
        return {
            ok: true,
            summaryLines,
            meta: { locationCount: validLocs.length, categories: catCounts, bundledImages }
        };
    }

    if (expectedType === 'programme') {
        const hasConfig = Boolean(data.config && typeof data.config === 'object' && !Array.isArray(data.config));
        const hasNcos = Array.isArray(data.ncos);
        const hasMonths = Boolean(data.months && typeof data.months === 'object' && !Array.isArray(data.months));

        if (!hasConfig && !hasNcos && !hasMonths) {
            return { ok: false, error: 'No programme settings, NCOs, or monthly schedules found in this export file.' };
        }

        const monthKeys = hasMonths
            ? Object.keys(data.months)
                .filter((k) => /^\d{4}_(1[0-2]|[1-9])$/.test(k))
                .sort((a, b) => {
                    const [ay, am] = a.split('_').map(Number);
                    const [by, bm] = b.split('_').map(Number);
                    return (ay - by) || (am - bm);
                })
            : [];

        if (hasConfig) {
            const u = Array.isArray(data.config.uniforms) ? data.config.uniforms.length : 0;
            const a = Array.isArray(data.config.activity_types) ? data.config.activity_types.length : 0;
            const c = Array.isArray(data.config.classifications) ? data.config.classifications.length : 0;
            const s = Array.isArray(data.config.staff) ? data.config.staff.length : 0;
            summaryLines.push(`Settings: ${u} uniforms, ${a} activity types, ${c} classifications, ${s} staff`);
        }
        if (hasNcos) {
            summaryLines.push(`Duty NCOs: ${data.ncos.length}`);
        }
        if (hasMonths) {
            const rangeText = monthKeys.length > 0
                ? (monthKeys.length > 6 ? `${monthKeys[0]} to ${monthKeys[monthKeys.length - 1]}` : monthKeys.join(', '))
                : 'none';
            summaryLines.push(`Monthly schedules: ${monthKeys.length} (${rangeText})`);
        }

        return {
            ok: true,
            summaryLines,
            meta: { hasConfig, hasNcos, hasMonths, monthKeys }
        };
    }

    return { ok: false, error: `Unsupported import type: ${expectedType}.` };
}

function appendImageStats(parts, res) {
    if (res.images_imported) {
        parts.push(`${res.images_imported} image${res.images_imported === 1 ? '' : 's'} imported`);
    }
    if (res.images_reused) {
        parts.push(`${res.images_reused} image${res.images_reused === 1 ? '' : 's'} reused`);
    }
    if (res.images_skipped) {
        parts.push(`${res.images_skipped} image${res.images_skipped === 1 ? '' : 's'} skipped`);
    }
}

function formatImportSuccessMessage(type, res) {
    if (!res || typeof res !== 'object') return 'Import completed.';
    if (type === 'org_charts') {
        const parts = [];
        if (res.created) parts.push(`${res.created} added`);
        if (res.updated) parts.push(`${res.updated} updated`);
        if (res.skipped) parts.push(`${res.skipped} skipped`);
        appendImageStats(parts, res);
        return `Org charts imported (${parts.join(', ') || '0 changes'}).`;
    }
    if (type === 'flights') {
        const parts = [];
        if (res.flights_created) parts.push(`${res.flights_created} flights added`);
        if (res.flights_updated) parts.push(`${res.flights_updated} flights updated`);
        if (res.members_added) parts.push(`${res.members_added} members added`);
        if (res.members_skipped) parts.push(`${res.members_skipped} duplicates skipped`);
        return `Flights imported (${parts.join(', ') || '0 changes'}).`;
    }
    if (type === 'map_locations') {
        const parts = [];
        if (res.created) parts.push(`${res.created} added`);
        if (res.updated) parts.push(`${res.updated} updated`);
        if (res.skipped) parts.push(`${res.skipped} skipped`);
        appendImageStats(parts, res);
        return `Map locations imported (${parts.join(', ') || '0 changes'}).`;
    }
    if (type === 'programme') {
        const parts = [];
        if (res.config_updated) parts.push('settings updated');
        if (res.ncos_added) parts.push(`${res.ncos_added} NCOs added`);
        if (res.months_imported) parts.push(`${res.months_imported} month${res.months_imported === 1 ? '' : 's'} imported`);
        return `Programme imported (${parts.join(', ') || '0 changes'}).`;
    }
    return 'Import completed.';
}

function getDialogEls() {
    return {
        dialog: document.getElementById('data-import-dialog'),
        title: document.getElementById('data-import-dialog-title'),
        desc: document.getElementById('data-import-dialog-desc'),
        fileInput: document.getElementById('data-import-file'),
        examplesWrap: document.getElementById('data-import-examples'),
        examplesList: document.getElementById('data-import-examples-list'),
        preview: document.getElementById('data-import-preview'),
        error: document.getElementById('data-import-error'),
        progSectionsWrap: document.getElementById('data-import-programme-sections'),
        secConfig: document.getElementById('data-import-sec-config'),
        secNcos: document.getElementById('data-import-sec-ncos'),
        secMonths: document.getElementById('data-import-sec-months'),
        modeSelect: document.getElementById('data-import-mode'),
        replaceWarning: document.getElementById('data-import-replace-warning'),
        confirmBtn: document.getElementById('btn-confirm-data-import'),
        cancelBtn: document.getElementById('btn-cancel-data-import')
    };
}

function updateConfirmButtonState() {
    const els = getDialogEls();
    if (!els.confirmBtn) return;

    if (!parsedImportPayload || !activeImportContext) {
        els.confirmBtn.disabled = true;
        return;
    }

    if (activeImportContext.type === 'programme') {
        const anyChecked = Boolean(
            (els.secConfig?.checked && !els.secConfig.disabled) ||
            (els.secNcos?.checked && !els.secNcos.disabled) ||
            (els.secMonths?.checked && !els.secMonths.disabled)
        );
        els.confirmBtn.disabled = !anyChecked;
        return;
    }

    els.confirmBtn.disabled = false;
}

function updateReplaceWarning() {
    const els = getDialogEls();
    if (!els.replaceWarning || !els.modeSelect) return;
    const isReplace = els.modeSelect.value === 'replace';
    els.replaceWarning.classList.toggle('hidden', !isReplace);
}

function clearActiveExampleSelection() {
    const els = getDialogEls();
    els.examplesList?.querySelectorAll('.data-import-example-item').forEach((btn) => {
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
    });
}

function readFileText(file) {
    if (typeof file.text === 'function') {
        return file.text();
    }
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
        reader.readAsText(file);
    });
}

async function inspectImportFile(file) {
    const els = getDialogEls();
    parsedImportPayload = null;
    selectedBundleFile = null;
    els.preview?.classList.add('hidden');
    els.error?.classList.add('hidden');
    if (els.preview) els.preview.innerHTML = '';
    if (els.error) els.error.textContent = '';

    if (!file || !activeImportContext) {
        updateConfirmButtonState();
        return;
    }

    const isZip = file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
    if (isZip) {
        if (!activeImportContext.acceptBundles) {
            if (els.error) {
                els.error.textContent = 'Please select a valid exported .json file for this element.';
                els.error.classList.remove('hidden');
            }
            updateConfirmButtonState();
            return;
        }

        if (els.preview) {
            els.preview.innerHTML = '<strong>Inspecting bundle&hellip;</strong>';
            els.preview.classList.remove('hidden');
        }
        updateConfirmButtonState();

        const fd = new FormData();
        fd.append('bundle_file', file);
        fd.append('preview', '1');

        let previewRes;
        try {
            previewRes = await apiFetch(activeImportContext.endpoint, 'POST', fd, { silent: true });
        } catch (err) {
            els.preview?.classList.add('hidden');
            if (els.error) {
                els.error.textContent = err.message || 'Could not inspect ZIP bundle.';
                els.error.classList.remove('hidden');
            }
            updateConfirmButtonState();
            return;
        }

        const validation = validateAndSummarizeImport(previewRes?.payload, activeImportContext.type, {
            bundledImages: previewRes?.bundled_images ?? 0
        });
        if (!validation.ok) {
            els.preview?.classList.add('hidden');
            if (els.error) {
                els.error.textContent = validation.error;
                els.error.classList.remove('hidden');
            }
            updateConfirmButtonState();
            return;
        }

        selectedBundleFile = file;
        parsedImportPayload = previewRes.payload;
        if (els.preview) {
            const itemsHtml = validation.summaryLines
                .map((line) => `<li>${escapeHtml(line)}</li>`)
                .join('');
            els.preview.innerHTML = `<strong>Ready to import:</strong><ul class="m-0 mt-xs">${itemsHtml}</ul>`;
            els.preview.classList.remove('hidden');
        }
        updateConfirmButtonState();
        return;
    }

    let parsed;
    try {
        const text = await readFileText(file);
        parsed = JSON.parse(text);
    } catch (err) {
        if (els.error) {
            els.error.textContent = 'Could not read JSON file. Please select a valid exported .json file.';
            els.error.classList.remove('hidden');
        }
        updateConfirmButtonState();
        return;
    }

    const validation = validateAndSummarizeImport(parsed, activeImportContext.type);
    if (!validation.ok) {
        if (els.error) {
            els.error.textContent = validation.error;
            els.error.classList.remove('hidden');
        }
        updateConfirmButtonState();
        return;
    }

    parsedImportPayload = parsed;
    if (els.preview) {
        const itemsHtml = validation.summaryLines
            .map((line) => `<li>${escapeHtml(line)}</li>`)
            .join('');
        els.preview.innerHTML = `<strong>Ready to import:</strong><ul class="m-0 mt-xs">${itemsHtml}</ul>`;
        els.preview.classList.remove('hidden');
    }

    if (activeImportContext.type === 'programme' && validation.meta) {
        const { hasConfig, hasNcos, hasMonths } = validation.meta;
        if (els.secConfig) {
            els.secConfig.disabled = !hasConfig;
            els.secConfig.checked = hasConfig;
        }
        if (els.secNcos) {
            els.secNcos.disabled = !hasNcos;
            els.secNcos.checked = hasNcos;
        }
        if (els.secMonths) {
            els.secMonths.disabled = !hasMonths;
            els.secMonths.checked = hasMonths;
        }
    }

    updateConfirmButtonState();
}

async function loadExampleFilesForDialog(expectedType) {
    const els = getDialogEls();
    if (!els.examplesWrap || !els.examplesList) return;

    try {
        const res = await apiFetch(`api/example_data.php?action=list&type=${encodeURIComponent(expectedType)}`, 'GET', null, { silent: true });
        if (!activeImportContext || activeImportContext.type !== expectedType) return;

        const files = Array.isArray(res?.files) ? res.files : [];
        if (files.length === 0) {
            els.examplesWrap.classList.add('hidden');
            els.examplesList.innerHTML = '';
            return;
        }

        els.examplesList.innerHTML = files.map((item) => {
            const isZip = item.format === 'zip';
            const badgeClass = isZip ? 'data-import-example-badge is-zip' : 'data-import-example-badge';
            const badgeLabel = isZip ? 'ZIP' : 'JSON';
            const subLine = item.summary ? `${item.filename} · ${item.summary}` : item.filename;
            return `
                <button type="button" class="data-import-example-item" data-example-file="${escapeHtml(item.filename)}" aria-pressed="false">
                    <span class="data-import-example-meta">
                        <span class="data-import-example-title">${escapeHtml(item.label || item.filename)}</span>
                        <span class="data-import-example-sub">${escapeHtml(subLine)}</span>
                    </span>
                    <span class="${badgeClass}">${badgeLabel}</span>
                </button>
            `;
        }).join('');
        els.examplesWrap.classList.remove('hidden');
    } catch (err) {
        els.examplesWrap.classList.add('hidden');
    }
}

function bindDialogOnce() {
    const els = getDialogEls();
    if (!els.dialog || els.dialog.dataset.bound === 'true') return;
    els.dialog.dataset.bound = 'true';

    els.modeSelect?.addEventListener('change', updateReplaceWarning);

    [els.secConfig, els.secNcos, els.secMonths].forEach((cb) => {
        cb?.addEventListener('change', updateConfirmButtonState);
    });

    els.cancelBtn?.addEventListener('click', () => {
        els.dialog.close('cancel');
    });

    els.examplesList?.addEventListener('click', async (e) => {
        const btn = e.target.closest('.data-import-example-item');
        if (!btn || !activeImportContext) return;

        const filename = btn.getAttribute('data-example-file');
        if (!filename) return;
        const expectedType = activeImportContext.type;

        clearActiveExampleSelection();
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
        if (els.fileInput) els.fileInput.value = '';
        els.error?.classList.add('hidden');
        if (els.error) els.error.textContent = '';
        if (els.preview) {
            els.preview.innerHTML = '<strong>Loading example file&hellip;</strong>';
            els.preview.classList.remove('hidden');
        }
        parsedImportPayload = null;
        selectedBundleFile = null;
        updateConfirmButtonState();

        try {
            const url = `api/example_data.php?action=fetch&type=${encodeURIComponent(expectedType)}&file=${encodeURIComponent(filename)}`;
            const { blob } = await apiFetch(url, 'GET', null, { responseType: 'blob', silent: true });
            if (!activeImportContext || activeImportContext.type !== expectedType) return;
            const mime = filename.toLowerCase().endsWith('.zip') ? 'application/zip' : 'application/json';
            const file = new File([blob], filename, { type: mime });
            await inspectImportFile(file);
        } catch (err) {
            els.preview?.classList.add('hidden');
            if (els.error) {
                els.error.textContent = err.message || 'Could not load example file.';
                els.error.classList.remove('hidden');
            }
            updateConfirmButtonState();
        }
    });

    els.fileInput?.addEventListener('change', async () => {
        clearActiveExampleSelection();
        const file = els.fileInput.files?.[0];
        await inspectImportFile(file);
    });

    els.confirmBtn?.addEventListener('click', async () => {
        if (!parsedImportPayload || !activeImportContext) return;
        const ctx = activeImportContext;
        const mode = els.modeSelect?.value || 'merge';

        let requestBody;
        if (selectedBundleFile) {
            const fd = new FormData();
            fd.append('bundle_file', selectedBundleFile);
            fd.append('mode', mode);
            requestBody = fd;
        } else {
            const body = {
                mode,
                payload: parsedImportPayload
            };
            if (ctx.type === 'programme') {
                body.sections = {
                    config: Boolean(els.secConfig?.checked && !els.secConfig.disabled),
                    ncos: Boolean(els.secNcos?.checked && !els.secNcos.disabled),
                    months: Boolean(els.secMonths?.checked && !els.secMonths.disabled)
                };
            }
            requestBody = body;
        }

        els.confirmBtn.disabled = true;
        try {
            const res = await apiFetch(ctx.endpoint, 'POST', requestBody);
            els.dialog.close('imported');
            Toast.show(formatImportSuccessMessage(ctx.type, res), 'success');
            if (typeof ctx.onImported === 'function') {
                await ctx.onImported(res);
            }
        } catch (err) {
            updateConfirmButtonState();
        }
    });

    els.dialog.addEventListener('close', () => {
        parsedImportPayload = null;
        selectedBundleFile = null;
        activeImportContext = null;
    });
}

/**
 * Opens the native `<dialog id="data-import-dialog">` for importing an exported element JSON file or ZIP bundle.
 *
 * @param {Object} options
 * @param {'org_charts'|'flights'|'map_locations'|'programme'} options.type - Expected export type.
 * @param {string} options.title - Modal heading.
 * @param {string} options.endpoint - Backend POST API endpoint (e.g. 'api/org_charts.php?action=import').
 * @param {boolean} [options.allowAppend=false] - Whether to offer the 'Append as new copies' mode.
 * @param {boolean} [options.acceptBundles=false] - Whether to accept `.zip` image bundles alongside `.json` files.
 * @param {Function} [options.onImported] - Optional async callback executed after successful import.
 */
export function openDataImportDialog({ type, title, endpoint, allowAppend = false, acceptBundles = false, onImported = null }) {
    const els = getDialogEls();
    if (!els.dialog) {
        Toast.show('Import dialog is unavailable on this page.', 'error');
        return;
    }
    bindDialogOnce();

    activeImportContext = { type, title, endpoint, allowAppend, acceptBundles, onImported };
    parsedImportPayload = null;
    selectedBundleFile = null;

    if (els.title) els.title.textContent = title || `Import ${TYPE_LABELS[type] || 'Data'}`;
    if (els.desc) {
        els.desc.textContent = acceptBundles
            ? `Choose a ${TYPE_LABELS[type] || 'data'} .zip bundle (with images) or .json file exported from Air Cadet Displayboard.`
            : `Choose a ${TYPE_LABELS[type] || 'data'} JSON file exported from Air Cadet Displayboard.`;
    }
    if (els.fileInput) {
        els.fileInput.value = '';
        els.fileInput.accept = acceptBundles
            ? '.zip,.json,application/zip,application/json'
            : '.json,application/json';
    }
    if (els.examplesWrap) {
        els.examplesWrap.classList.add('hidden');
    }
    if (els.examplesList) {
        els.examplesList.innerHTML = '';
    }
    if (els.preview) {
        els.preview.innerHTML = '';
        els.preview.classList.add('hidden');
    }
    if (els.error) {
        els.error.textContent = '';
        els.error.classList.add('hidden');
    }

    if (els.modeSelect) {
        const options = [
            '<option value="merge">Merge (update matching, add new)</option>'
        ];
        if (allowAppend) {
            options.push('<option value="append">Append (always add as new copies)</option>');
        }
        options.push('<option value="replace">Replace All (delete existing first)</option>');
        els.modeSelect.innerHTML = options.join('');
        els.modeSelect.value = 'merge';
    }

    if (els.progSectionsWrap) {
        const isProg = type === 'programme';
        els.progSectionsWrap.classList.toggle('hidden', !isProg);
        if (isProg) {
            [els.secConfig, els.secNcos, els.secMonths].forEach((cb) => {
                if (cb) {
                    cb.checked = true;
                    cb.disabled = false;
                }
            });
        }
    }

    updateReplaceWarning();
    updateConfirmButtonState();

    if (!els.dialog.open) {
        els.dialog.showModal();
    }
    loadExampleFilesForDialog(type);
}