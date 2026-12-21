// js/displayboard/slides/programme-slide.js
import { apiFetch } from '../../api.js';
import { escapeHtml, sanitizeCssColor } from '../../utils/sanitize.js';
import { openModal, closeModal, bindModalBackdropClose } from '../../utils/modal.js';
import {
    buildOrderedProgrammeActivityRows,
    formatProgrammeDateHeading,
    normalizeProgrammeSlideMode
} from '../../utils/displayboard-sync.js';

/**
 * Determines whether a hex color is visually light based on perceived luma.
 *
 * @param {string} hex Hex color string (e.g. '#ffffff').
 * @returns {boolean} True when light.
 */
export function isLight(hex) {
    if (!hex) return true;
    const c = hex.substring(1);
    const rgb = parseInt(c, 16);
    const r = (rgb >> 16) & 0xff;
    const g = (rgb >> 8) & 0xff;
    const b = (rgb >> 0) & 0xff;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return luma > 128;
}

/**
 * Renders the placeholder container for a programme slide (populated asynchronously).
 *
 * @param {Object} slide Slide record.
 * @param {Object} data Parsed slide JSON content.
 * @param {string} titleHtml Pre-rendered slide title HTML.
 * @returns {string} Slide inner HTML.
 */
export function renderProgrammeSlide(slide, data, titleHtml) {
    const mode = normalizeProgrammeSlideMode(data.mode);
    const specificDate = data.specificDate || '';
    return `
        <div class="slide-content slide-content-programme">
            ${titleHtml}
            <div class="programme-slide-container" id="prog-container-${escapeHtml(slide.id)}" data-slide-id="${escapeHtml(slide.id)}" data-mode="${escapeHtml(mode)}" data-date="${escapeHtml(specificDate)}" data-orig-mode="${escapeHtml(mode)}" data-orig-date="${escapeHtml(specificDate)}">
                <div class="programme-loading-container"><span class="material-symbols-outlined programme-loading-spinner">autorenew</span></div>
            </div>
        </div>`;
}

/**
 * Creates the controller managing programme slide fetching, night rendering, date shifting, and settings dialog.
 *
 * @param {Object} deps
 */
export function createProgrammeSlideController({
    getProgrammeConfig,
    getGlobalConfigPromise,
    isKioskMode,
    isEditMode,
    isPaused,
    togglePause,
    getSlides,
    updateSlide,
    updateMonitor,
    revertTimeoutMs = 30000
}) {
    function renderProgrammeNight(container, data) {
        const programmeConfig = getProgrammeConfig();
        const night = data.night;
        const dateStr = data.date;
        const prevDate = data.prev_date;
        const nextDate = data.next_date;
        const monthNotes = data.month_notes || data.month_comments || [];

        const slideId = container.getAttribute('data-slide-id');
        const dateFormatted = formatProgrammeDateHeading(dateStr);

        let editActionHtml = '';
        if (!isKioskMode && isEditMode()) {
            editActionHtml = `<button class="btn-primary ml-md" data-action="openProgrammeSettings" data-id="${escapeHtml(slideId)}" title="Slide Settings"><span class="material-symbols-outlined">settings</span></button>`;
        }

        const prevBtnHtml = prevDate ? `<button type="button" data-action="shiftProgrammeSlideDate" data-date="${escapeHtml(prevDate)}" class="prog-nav-btn" aria-label="Previous Parade Night" title="Previous Parade Night"><span class="material-symbols-outlined">chevron_left</span></button>` : '';
        const nextBtnHtml = nextDate ? `<button type="button" data-action="shiftProgrammeSlideDate" data-date="${escapeHtml(nextDate)}" class="prog-nav-btn" aria-label="Next Parade Night" title="Next Parade Night"><span class="material-symbols-outlined">chevron_right</span></button>` : '';

        let uniformBadgeHtml = '';
        if (night && night.uniform) {
            let unifStyleStr = '';
            if (programmeConfig && programmeConfig.uniforms) {
                const unifObj = programmeConfig.uniforms.find((u) => u.name === night.uniform);
                const safeColor = unifObj && unifObj.color ? sanitizeCssColor(unifObj.color) : '';
                if (safeColor) {
                    unifStyleStr = ` style="background-color: ${safeColor}; color: ${isLight(safeColor) ? '#000' : '#fff'};"`;
                }
            }
            uniformBadgeHtml = `
            <div class="prog-uniform-inline">
                <span class="prog-uniform-label"><span class="material-symbols-outlined" aria-hidden="true">checkroom</span> Uniform</span>
                <span class="prog-uniform-chip"${unifStyleStr}>${escapeHtml(night.uniform)}</span>
            </div>`;
        }

        let html = `<div class="prog-slide-body">
            <div class="prog-card-topbar">
                <div class="prog-date-nav">
                    ${prevBtnHtml}
                    ${nextBtnHtml}
                    <h2 class="prog-slide-date-title">${escapeHtml(dateFormatted)}</h2>
                    ${editActionHtml}
                </div>
                ${uniformBadgeHtml}
            </div>`;

        if (!night) {
            html += `<div class="prog-empty-msg"><h3>No Programme Found</h3><p>For date: ${escapeHtml(dateStr || 'Unknown')}</p></div></div>`;
            container.innerHTML = html;
            return;
        }

        if (night.duty_nco || night.duty_cadet) {
            html += `
            <div class="prog-info-card prog-duties-card">
                <h3><span class="material-symbols-outlined vertical-align-middle" aria-hidden="true">assignment_ind</span> Duties</h3>
                <div class="prog-duties-grid">
                    ${night.duty_nco ? `<div class="prog-duty-item"><span class="prog-duty-label">Duty NCO</span> <strong>${escapeHtml(night.duty_nco)}</strong></div>` : ''}
                    ${night.duty_cadet ? `<div class="prog-duty-item"><span class="prog-duty-label">Duty Cadet</span> <strong>${escapeHtml(night.duty_cadet)}</strong></div>` : ''}
                </div>
            </div>`;
        }

        const orderedClassifications = (Array.isArray(data.classifications) && data.classifications.length > 0)
            ? data.classifications
            : (programmeConfig && Array.isArray(programmeConfig.classifications) ? programmeConfig.classifications : []);
        const activityRows = buildOrderedProgrammeActivityRows(night.activities, orderedClassifications);

        if (activityRows.length > 0) {
            html += `
            <div class="prog-table-wrapper" tabindex="0" role="region" aria-label="Parade Night Activities">
                <table class="prog-table">
                    <thead>
                        <tr>
                            <th scope="col">Classification</th>
                            <th scope="col">Activity</th>
                        </tr>
                    </thead>
                    <tbody>
            `;

            activityRows.forEach((row) => {
                let actStyleStr = '';
                if (programmeConfig && programmeConfig.activity_types && row.activity_type) {
                    const typeObj = programmeConfig.activity_types.find((t) => t.name === row.activity_type);
                    const safeColor = typeObj && typeObj.color ? sanitizeCssColor(typeObj.color) : '';
                    if (safeColor) {
                        actStyleStr = ` style="background-color: ${safeColor}; color: ${isLight(safeColor) ? '#000' : '#fff'};"`;
                    }
                }

                html += `
                    <tr>
                        <th scope="row" class="class-col">
                            <div class="prog-class-name">${escapeHtml(row.classification)}</div>
                            ${row.activity_type ? `<span class="prog-act-type-tag"${actStyleStr}>${escapeHtml(row.activity_type)}</span>` : ''}
                        </th>
                        <td class="act-col">
                            <div class="prog-act-name">${escapeHtml(row.name)}</div>
                            ${row.instructor ? `<div class="prog-act-instructor">${escapeHtml(row.instructor)}</div>` : ''}
                        </td>
                    </tr>
                `;
            });

            html += `
                    </tbody>
                </table>
            </div>`;
        } else {
            html += `<p class="prog-empty-msg">No activities scheduled for this night.</p>`;
        }

        if ((night.notes && night.notes.length > 0) || (monthNotes && monthNotes.length > 0)) {
            let notesHtml = '';
            if (night.notes && night.notes.length > 0) {
                notesHtml += night.notes.map((n) => typeof n === 'string' ? n.trim() : n).filter((n) => n).map((n) => `<li>${escapeHtml(n)}</li>`).join('');
            }
            if (monthNotes && monthNotes.length > 0) {
                if (notesHtml) notesHtml += `<hr class="prog-notes-divider">`;
                notesHtml += monthNotes.map((n) => typeof n === 'string' ? n.trim() : n).filter((n) => n).map((n) => `<li class="italic">${escapeHtml(n)}</li>`).join('');
            }

            if (notesHtml) {
                html += `
                <div class="prog-info-card prog-notes-card">
                    <h3><span class="material-symbols-outlined vertical-align-middle" aria-hidden="true">info</span> Notes</h3>
                    <ul class="prog-notes-list">${notesHtml}</ul>
                </div>`;
            }
        }

        html += `</div>`;
        container.innerHTML = html;
    }

    async function loadProgrammeSlidesData() {
        const containers = document.querySelectorAll('.programme-slide-container');
        if (containers.length === 0) return;

        const configPromise = getGlobalConfigPromise();
        if (!getProgrammeConfig() && configPromise) {
            await configPromise;
        }

        for (const container of containers) {
            const mode = normalizeProgrammeSlideMode(container.getAttribute('data-mode'));
            const specificDate = container.getAttribute('data-date');

            let url = `api/programme.php?action=night&mode=${encodeURIComponent(mode)}`;
            if (mode === 'specific' && specificDate) {
                url += `&date=${encodeURIComponent(specificDate)}`;
            }

            try {
                const data = await apiFetch(url);
                if (data) {
                    renderProgrammeNight(container, data);
                } else {
                    container.innerHTML = `<div class="prog-empty-msg"><h2>No Programme Found</h2><p>For date: Unknown</p></div>`;
                }
            } catch (e) {
                console.error('loadProgrammeSlidesData error:', e);
                container.innerHTML = `<div class="prog-error-msg"><h2>Error loading programme</h2></div>`;
            }
        }
    }

    function shiftProgrammeSlideDate(btn, targetDate) {
        const c = btn.closest('.programme-slide-container');
        if (!c) return;

        c.setAttribute('data-mode', 'specific');
        c.setAttribute('data-date', targetDate);
        c.setAttribute('data-temp-shifted', 'true');
        loadProgrammeSlidesData();

        if (!isPaused()) {
            togglePause();
            c.autoPaused = true;
        }

        if (c.revertTimeout) clearTimeout(c.revertTimeout);
        c.revertTimeout = setTimeout(() => {
            c.removeAttribute('data-temp-shifted');
            c.setAttribute('data-mode', c.getAttribute('data-orig-mode'));
            c.setAttribute('data-date', c.getAttribute('data-orig-date'));
            loadProgrammeSlidesData();

            if (c.autoPaused) {
                if (isPaused()) togglePause();
                c.autoPaused = false;
            }
            updateMonitor.checkNow();
        }, revertTimeoutMs);
    }

    function ensureProgrammeSettingsDialog() {
        let dialog = document.getElementById('prog-settings-dialog');
        if (!dialog) {
            dialog = document.createElement('dialog');
            dialog.id = 'prog-settings-dialog';
            dialog.className = 'prog-settings-dialog';
            dialog.setAttribute('aria-labelledby', 'prog-settings-dialog-title');
            dialog.setAttribute('closedby', 'any');
            dialog.innerHTML = `
                <div class="prog-settings-dialog-body flex-col">
                    <h2 id="prog-settings-dialog-title">Programme Slide Settings</h2>
                    <input type="hidden" id="prog-slide-id">

                    <label for="prog-slide-mode" class="prog-form-label">Date Mode</label>
                    <select id="prog-slide-mode" class="prog-form-input">
                        <option value="next">Tonight / Next Parade Night</option>
                        <option value="following">Following Parade Night (After Tonight)</option>
                        <option value="specific">Specific Date</option>
                    </select>

                    <div id="prog-slide-date-container" class="hidden">
                        <label for="prog-slide-date" class="prog-form-label">Specific Date</label>
                        <input type="date" id="prog-slide-date" class="prog-form-input">
                    </div>

                    <div class="flex-row gap-sm justify-end">
                        <button type="button" class="btn btn-secondary" data-action="closeProgrammeSettings">Cancel</button>
                        <button type="button" class="btn btn-primary" data-action="saveProgrammeSettings">Save</button>
                    </div>
                </div>
            `;
            document.body.appendChild(dialog);
        }

        if (!dialog.dataset.bound) {
            dialog.dataset.bound = 'true';
            const modeSelect = document.getElementById('prog-slide-mode');
            const dateContainer = document.getElementById('prog-slide-date-container');
            if (modeSelect && dateContainer) {
                modeSelect.addEventListener('change', (e) => {
                    dateContainer.classList.toggle('hidden', e.target.value !== 'specific');
                });
            }
            bindModalBackdropClose(dialog);
        }

        return dialog;
    }

    function closeSettings() {
        closeModal(document.getElementById('prog-settings-dialog'));
    }

    function openSettings(slideId) {
        const dialog = ensureProgrammeSettingsDialog();
        const slide = getSlides().find((s) => s.id == slideId);
        if (!slide) return;
        const data = JSON.parse(slide.content);
        const normalizedMode = normalizeProgrammeSlideMode(data.mode);

        document.getElementById('prog-slide-id').value = slideId;
        document.getElementById('prog-slide-mode').value = normalizedMode;
        document.getElementById('prog-slide-date').value = data.specificDate || '';
        document.getElementById('prog-slide-date-container').classList.toggle('hidden', normalizedMode !== 'specific');

        openModal(dialog);
    }

    async function saveSettings() {
        const slideId = document.getElementById('prog-slide-id').value;
        const mode = normalizeProgrammeSlideMode(document.getElementById('prog-slide-mode').value);
        const specificDate = document.getElementById('prog-slide-date').value;

        const slide = getSlides().find((s) => s.id == slideId);
        if (!slide) return;
        const data = JSON.parse(slide.content);
        data.mode = mode;
        data.specificDate = mode === 'specific' ? specificDate : '';

        await updateSlide(slide.id, slide.type, data);
        closeSettings();
    }

    return {
        loadProgrammeSlidesData,
        renderProgrammeNight,
        shiftProgrammeSlideDate,
        openSettings,
        closeSettings,
        saveSettings
    };
}
