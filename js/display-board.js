import { apiFetch } from "./api.js";
import { Auth } from "./auth.js";
import { Toast } from "./components/Toast.js";
import { Pagination } from "./components/Pagination.js";
import { setupDragAndDrop } from "./utils/dragDrop.js";
import { escapeHtml, sanitizeUrl } from "./utils/sanitize.js";
import { isKioskModeActive, setupKioskExitGesture } from "./utils/kiosk.js";
import { AWARD_CATEGORIES } from "./utils/awards-catalogue.js";
import { buildAwardsSlidePages } from "./utils/awards-slides.js";
import {
    DEFAULT_MAP_CENTRE,
    buildMapSlideMarkup,
    computeBoundsFromLocations,
    destroyAllMapInstances,
    mountMapSlide,
    refreshActiveMapSize,
    selectSlideLocations
} from "./utils/map-slides.js";
import { buildOrgChartSlideMarkup } from "./utils/org-chart-slides.js";
import { buildFlightsSlidePages } from "./utils/flights-slides.js";
import {
    buildOrderedProgrammeActivityRows,
    computeSlideMotionTiming,
    createDisplayboardUpdateMonitor,
    formatProgrammeDateHeading,
    normalizeProgrammeSlideMode,
    syncAllSlideImageMotions,
    syncSlideImageHydration
} from "./utils/displayboard-sync.js";

// Configuration
const DISPLAY_CONFIG = {
    DEFAULT_INTERVAL_MS: 10000,
    INITIAL_LOAD_DELAY_MS: 50,
    PROGRAMME_REVERT_TIMEOUT_MS: 30000,
    UPDATE_POLL_INTERVAL_MS: 60000
};

const isKioskMode = isKioskModeActive();
if (isKioskMode) {
    document.body.classList.add('kiosk-mode');
}

let currentSlides = [];
let renderedSlides = [];
let awardsDataCache = [];
let awardsDataLoaded = false;
let mapLocationsCache = [];
let mapLocationsLoaded = false;
let orgChartsCache = [];
let orgChartsLoaded = false;
let flightsDataCache = [];
let flightsDataLoaded = false;
const editPreviewPageMap = new Map();
let currentIndex = 0;
let slideInterval = null;
let isPaused = false;
let editMode = false;
let currentSetId = null;
let INTERVAL_MS = DISPLAY_CONFIG.DEFAULT_INTERVAL_MS;

const updateMonitor = createDisplayboardUpdateMonitor({
    fetchUpdatesFn: () => apiFetch('api/slides.php?action=check_updates', 'GET', null, { silent: true }),
    shouldDeferFn: () => editMode || Boolean(document.querySelector('dialog[open], .modal:not(.hidden), .programme-slide-container[data-temp-shifted="true"]')),
    pollIntervalMs: DISPLAY_CONFIG.UPDATE_POLL_INTERVAL_MS,
    onAssetVersionChanged: () => window.location.reload(),
    onContentUpdated: () => Promise.all([loadGlobalConfig(), ensureAwardsLoaded(true), ensureMapLocationsLoaded(true), ensureOrgChartsLoaded(true), ensureFlightsLoaded(true)]).then(() => loadActiveSet()),
    onDayRolledOver: () => loadProgrammeSlidesData()
});

// DOM Elements
const viewer = document.getElementById('slide-viewer');
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');
const btnPausePlay = document.getElementById('btn-pause-play');
const menuTriggerIcon = document.querySelector('.expandable-menu-trigger span');
const btnEditMode = document.getElementById('btn-edit-mode');
const btnLogout = document.getElementById('btn-logout');

// Modal Elements
const loginModal = document.getElementById('login-modal');
const galleryModal = document.getElementById('gallery-modal');
const reorderModal = document.getElementById('reorder-modal');

/**
 * Closes all open modals (login, gallery, reorder, programme settings).
 */
function closeAllModals() {
    [loginModal, galleryModal, reorderModal].forEach(m => {
        if (m) m.classList.add('hidden');
    });
    const progDialog = document.getElementById('prog-settings-dialog');
    if (progDialog) {
        if (typeof progDialog.close === 'function') {
            if (progDialog.open) progDialog.close();
        } else {
            progDialog.removeAttribute('open');
        }
    }
    const awardsDialog = document.getElementById('awards-slide-dialog');
    if (awardsDialog) {
        if (typeof awardsDialog.close === 'function') {
            if (awardsDialog.open) awardsDialog.close();
        } else {
            awardsDialog.removeAttribute('open');
        }
    }
}


// --- Edit Mode & Authentication ---

// --- Slide Rendering ---

/**
 * Renders an empty state 'dummy' slide when no slides are available, offering creation options.
 *
 * @returns {string} The HTML string for the dummy slide.
 */
function renderDummySlide() {
    return `
        <div class="slide" id="slide-dummy">
            <h1>Add New Slide</h1>
            <div class="dummy-slide-actions" style="display: flex; gap: var(--space-md); justify-content: center; flex-wrap: wrap; margin-top: 3rem;">
                <button class="dummy-slide-btn" data-action="createNewSlide" data-type="text">
                    <span class="material-symbols-outlined">description</span>
                    <span>Text Slide</span>
                </button>
                <button class="dummy-slide-btn" data-action="createNewSlide" data-type="image">
                    <span class="material-symbols-outlined">image</span>
                    <span>Image Slide</span>
                </button>
                <button class="dummy-slide-btn" data-action="createNewSlide" data-type="programme">
                    <span class="material-symbols-outlined">calendar_today</span>
                    <span>Programme Slide</span>
                </button>
                <button class="dummy-slide-btn" data-action="createNewSlide" data-type="qr">
                    <span class="material-symbols-outlined">qr_code</span>
                    <span>QR Code</span>
                </button>
                <button class="dummy-slide-btn" data-action="openNewAwardsDialog">
                    <span class="material-symbols-outlined">military_tech</span>
                    <span>Awards Slide</span>
                </button>
                <button class="dummy-slide-btn" data-action="openNewMapDialog">
                    <span class="material-symbols-outlined">map</span>
                    <span>Area Map</span>
                </button>
                <button class="dummy-slide-btn" data-action="openNewOrgChartDialog">
                    <span class="material-symbols-outlined">account_tree</span>
                    <span>Org Chart</span>
                </button>
                <button class="dummy-slide-btn" data-action="openNewFlightsDialog">
                    <span class="material-symbols-outlined">groups</span>
                    <span>Flights</span>
                </button>
            </div>
        </div>`;
}

/**
 * Renders the title element for a slide, adding inline edit markers if in edit mode.
 *
 * @param {Object} slide - The slide object.
 * @param {Object} data - The parsed configuration data of the slide.
 * @returns {string} The HTML string for the slide title.
 */
function renderSlideTitle(slide, data) {
    let titleHtml = data.title ? `<h1>${escapeHtml(data.title)}</h1>` : '';
    if (editMode) {
        titleHtml = `
            <div class="editable-container" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="title">
                ${titleHtml || '<h1 class="slide-placeholder">[No Title]</h1>'}
                <span class="material-symbols-outlined edit-marker">edit</span>
            </div>`;
    }
    return titleHtml;
}

/**
 * Renders the slide management toolbar (reorder, delete) when in edit mode.
 *
 * @param {Object} slide - The slide object.
 * @returns {string} The HTML string for the toolbar, or empty string if not in edit mode.
 */
function renderSlideToolbar(slide) {
    if (!editMode) return '';
    return `
        <div class="edit-toolbar">
            <button class="btn-secondary" data-action="openReorderModal" title="Reorder Slides"><span class="material-symbols-outlined">format_list_numbered</span></button>
            <button class="btn-primary" data-action="deleteSlide" data-id="${slide.id}" title="Delete Slide"><span class="material-symbols-outlined">delete</span></button>
        </div>`;
}

/**
 * Renders a text-type slide.
 *
 * @param {Object} slide - The slide object.
 * @param {Object} data - The parsed configuration data of the slide.
 * @param {string} titleHtml - The pre-rendered HTML for the title.
 * @returns {string} The HTML string for the text slide.
 */
function renderTextSlide(slide, data, titleHtml) {
    let bodyHtml = `<div>${data.body || ''}</div>`;
    if (editMode) {
        bodyHtml = `
            <div class="editable-container" data-action="startEdit" data-id="${slide.id}" data-field="body">
                ${bodyHtml || '<div class="slide-placeholder">[No Content]</div>'}
                <span class="material-symbols-outlined edit-marker">edit</span>
            </div>`;
    }
    return `
        <div class="slide-content">
            ${titleHtml}
            ${bodyHtml}
        </div>`;
}

/**
 * Renders an image-type slide with art-direction (focus points) and description banners.
 *
 * @param {Object} slide - The slide object.
 * @param {Object} data - The parsed configuration data of the slide.
 * @param {string} titleHtml - The pre-rendered HTML for the title.
 * @returns {string} The HTML string for the image slide.
 */
function renderImageSlide(slide, data, titleHtml) {
    let descriptionHtml = '';
    if (data.description || editMode) {
        let innerDesc = data.description ? escapeHtml(data.description) : (editMode ? 'Click to add a description...' : '');
        if (innerDesc) {
            if (editMode) {
                descriptionHtml = `<div class="editable-container slide-description-banner editable-desc" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="description">
                    ${innerDesc}
                    <span class="material-symbols-outlined edit-marker">edit</span>
                </div>`;
            } else {
                descriptionHtml = `<div class="slide-description-banner">
                    ${innerDesc}
                </div>`;
            }
        }
    }

    const safeImageUrl = sanitizeUrl(data.imageUrl);
    const focusX = Number(data.focusX ?? 50);
    const focusY = Number(data.focusY ?? 50);
    let imgHtml = `
        <div class="slide-image-container">
            <div class="slide-image-frame">
                <img data-slide-src="${escapeHtml(safeImageUrl)}" data-focus-x="${focusX}" data-focus-y="${focusY}" alt="${escapeHtml(data.title || 'Slide Image')}" decoding="async" style="object-position: ${focusX}% ${focusY}%; --focus-x: ${focusX}%; --focus-y: ${focusY}%;">
            </div>
            ${descriptionHtml}
        </div>`;
    
    let imageActionHtml = '';
    if (editMode) {
        imageActionHtml = `
            <div class="editable-container editable-image-action flex-center" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="image">
                ${imgHtml}
                <span class="material-symbols-outlined edit-marker">image</span>
            </div>`;
    } else {
        imageActionHtml = `<div class="image-action-container">${imgHtml}</div>`;
    }
    
    return `
        <div class="slide-content slide-content-image">
            ${titleHtml}
            ${imageActionHtml}
        </div>`;
}

/**
 * Renders a programme-type slide, delegating the actual content rendering to a later asynchronous fetch.
 *
 * @param {Object} slide - The slide object.
 * @param {Object} data - The parsed configuration data of the slide.
 * @param {string} titleHtml - The pre-rendered HTML for the title.
 * @returns {string} The HTML string for the programme slide container.
 */
function renderProgrammeSlide(slide, data, titleHtml) {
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
 * Renders a QR Code slide. Generates an SVG QR Code on the fly based on data.
 *
 * @param {Object} slide - The slide object.
 * @param {Object} data - The parsed configuration data of the slide.
 * @param {string} titleHtml - The pre-rendered HTML for the title.
 * @returns {string} The HTML string for the QR slide.
 */
function renderQRSlide(slide, data, titleHtml) {
    let descriptionHtml = '';
    if (data.description || editMode) {
        let innerDesc = data.description ? escapeHtml(data.description) : (editMode ? 'Click to add a description...' : '');
        if (innerDesc) {
            if (editMode) {
                descriptionHtml = `<div class="editable-container slide-description-banner editable-desc" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="description">
                    ${innerDesc}
                    <span class="material-symbols-outlined edit-marker">edit</span>
                </div>`;
            } else {
                descriptionHtml = `<div class="slide-description-banner">
                    ${innerDesc}
                </div>`;
            }
        }
    }

    const qrData = data.qrData || window.location.href;
    let qrSvg = '';
    try {
        const qr = new QRCode({
            content: qrData,
            padding: 2,
            width: 320,
            height: 320,
            color: 'var(--qr-fg)',
            background: 'var(--qr-bg)',
            ecl: 'M',
            join: true
        });
        qrSvg = qr.svg({ container: 'svg-viewbox' });
    } catch (e) {
        console.error("QR Code Error:", e);
        qrSvg = '<div class="slide-placeholder">[Invalid QR Code Data]</div>';
    }

    let qrHtml = `
        <div class="slide-qr-container flex-col align-center">
            <div class="qr-svg-wrapper flex-center">
                ${qrSvg}
            </div>
            ${descriptionHtml}
        </div>`;
    
    let qrActionHtml = '';
    if (editMode) {
        qrActionHtml = `
            <div class="editable-container editable-image-action flex-center" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="qrData">
                ${qrHtml}
                <span class="material-symbols-outlined edit-marker">qr_code</span>
            </div>`;
    } else {
        qrActionHtml = `<div class="image-action-container flex-center">${qrHtml}</div>`;
    }
    
    return `
        <div class="slide-content slide-content-qr flex-col align-center text-center">
            ${titleHtml}
            ${qrActionHtml}
        </div>`;
}

/**
 * Renders a full slide element, dispatching to specific type renderers based on configuration.
 *
 * @param {Object} slide - The slide object containing `type` and `content`.
 * @returns {string} The HTML string for the complete slide element.
 */
function renderSlide(slide) {
    if (slide.isDummy) {
        return renderDummySlide();
    }

    try {
        const data = JSON.parse(slide.content);
        const titleHtml = renderSlideTitle(slide, data);
        let content = '';

        if (slide.type === 'text') {
            content = renderTextSlide(slide, data, titleHtml);
        } else if (slide.type === 'image') {
            content = renderImageSlide(slide, data, titleHtml);
        } else if (slide.type === 'programme') {
            content = renderProgrammeSlide(slide, data, titleHtml);
        } else if (slide.type === 'qr') {
            content = renderQRSlide(slide, data, titleHtml);
        } else if (slide.type === 'map') {
            return `
                <div class="slide" id="slide-${slide.id}">
                    ${renderSlideToolbar(slide)}
                    ${buildMapSlideMarkup(slide, data, mapLocationsCache, editMode)}
                </div>
            `;
        } else if (slide.type === 'org_chart') {
            return `
                <div class="slide" id="slide-${slide.id}">
                    ${renderSlideToolbar(slide)}
                    ${buildOrgChartSlideMarkup(slide, data, orgChartsCache, editMode)}
                </div>
            `;
        }

        const toolbarHtml = renderSlideToolbar(slide);

        return `
            <div class="slide" id="slide-${slide.id}">
                ${toolbarHtml}
                ${content}
            </div>
        `;
    } catch(e) {
        return `<div class="slide" id="slide-${slide.id}"><h1>Error parsing slide</h1></div>`;
    }
}

/**
 * Ensures cached awards data is fetched from api/awards.php when needed for `awards` slides.
 *
 * @param {boolean} [forceRefresh=false] - Whether to bypass the session cache.
 * @returns {Promise<Array<Object>>}
 */
async function ensureAwardsLoaded(forceRefresh = false) {
    if (awardsDataLoaded && !forceRefresh) return awardsDataCache;
    try {
        const res = await apiFetch('api/awards.php?action=list');
        awardsDataCache = Array.isArray(res?.awards) ? res.awards : [];
        awardsDataLoaded = true;
    } catch (e) {
        console.error('Failed to load awards dataset', e);
        awardsDataCache = [];
    }
    return awardsDataCache;
}

/**
 * Ensures cached map locations are fetched from api/map_locations.php when needed for `map` slides.
 *
 * @param {boolean} [forceRefresh=false] - Whether to bypass the session cache.
 * @returns {Promise<Array<Object>>}
 */
async function ensureMapLocationsLoaded(forceRefresh = false) {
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

/**
 * Ensures cached org charts are fetched from api/org_charts.php when needed for `org_chart` slides.
 *
 * @param {boolean} [forceRefresh=false] - Whether to bypass the session cache.
 * @returns {Promise<Array<Object>>}
 */
async function ensureOrgChartsLoaded(forceRefresh = false) {
    if (orgChartsLoaded && !forceRefresh) return orgChartsCache;
    try {
        const res = await apiFetch('api/org_charts.php?action=list');
        orgChartsCache = Array.isArray(res?.charts) ? res.charts : [];
        orgChartsLoaded = true;
    } catch (e) {
        console.error('Failed to load org charts', e);
        orgChartsCache = [];
    }
    return orgChartsCache;
}

/**
 * Ensures cached flights data is fetched from api/flights.php when needed for `flights` slides.
 *
 * @param {boolean} [forceRefresh=false] - Whether to bypass the session cache.
 * @returns {Promise<Array<Object>>}
 */
async function ensureFlightsLoaded(forceRefresh = false) {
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

/**
 * Expands `currentSlides` into virtual `renderedSlides`, splitting multi-page `awards` slides
 * during playback and omitting empty timeline/category slides unless in editMode.
 *
 * @param {Array<Object>} slidesToProcess - Active slides in the current set.
 * @returns {Array<{domId: string, html: string}>}
 */
function buildRenderedSlideItems(slidesToProcess) {
    const output = [];

    for (const slide of slidesToProcess) {
        if (slide.isDummy) {
            output.push({ domId: 'slide-dummy', html: renderDummySlide() });
            continue;
        }

        if (slide.type !== 'awards' && slide.type !== 'flights') {
            output.push({ domId: `slide-${slide.id}`, html: renderSlide(slide) });
            continue;
        }

        let data = {};
        try {
            data = JSON.parse(slide.content);
        } catch (e) {
            output.push({
                domId: `slide-${slide.id}`,
                html: `<div class="slide" id="slide-${slide.id}"><h1>Error parsing slide</h1></div>`
            });
            continue;
        }

        const built = slide.type === 'flights'
            ? buildFlightsSlidePages(slide, data, flightsDataCache, { editMode })
            : buildAwardsSlidePages(slide, data, awardsDataCache, { editMode });

        if (!editMode) {
            if (built.skipInPlayback) {
                continue;
            }
            built.pages.forEach((pageHtml, pageIdx) => {
                const domId = `slide-${slide.id}-p${pageIdx}`;
                output.push({
                    domId,
                    html: `<div class="slide" id="${escapeHtml(domId)}">${pageHtml}</div>`
                });
            });
        } else {
            const totalPages = built.pages.length;
            const currentPage = Math.min(totalPages - 1, Math.max(0, editPreviewPageMap.get(String(slide.id)) || 0));
            editPreviewPageMap.set(String(slide.id), currentPage);

            const skipBadge = built.skipInPlayback
                ? `<div class="awards-edit-skip-banner"><span class="material-symbols-outlined">visibility_off</span> 0 matching awards — skipped during playback</div>`
                : '';
            const pageNav = totalPages > 1
                ? `<div class="awards-edit-page-bar">
                        <button type="button" class="btn-secondary" data-action="previewAwardsPage" data-id="${escapeHtml(slide.id)}" data-delta="-1" title="Previous Page"><span class="material-symbols-outlined">chevron_left</span></button>
                        <span>Page ${currentPage + 1} / ${totalPages}</span>
                        <button type="button" class="btn-secondary" data-action="previewAwardsPage" data-id="${escapeHtml(slide.id)}" data-delta="1" title="Next Page"><span class="material-symbols-outlined">chevron_right</span></button>
                   </div>`
                : '';

            const domId = `slide-${slide.id}`;
            output.push({
                domId,
                html: `
                    <div class="slide" id="${escapeHtml(domId)}">
                        ${renderSlideToolbar(slide)}
                        ${skipBadge}
                        ${pageNav}
                        ${built.pages[currentPage] || ''}
                    </div>
                `
            });
        }
    }

    return output;
}

let allActiveSets = [];

/**
 * Loads the currently active slide set(s) from the backend API and initializes the slideshow.
 */
async function loadActiveSet() {
    try {
        const data = await apiFetch('api/slides.php?action=active_set');
        if (data) {
            updateMonitor.recordBaseline({
                lastUpdated: data.last_updated,
                serverDate: data.server_date,
                assetVersion: data.asset_version
            });
        }
        
        if (data && data.sets && data.sets.length > 0) {
            allActiveSets = data.sets;
            renderSlideshowMenu();
            if (currentSetId && allActiveSets.find(s => s.id == currentSetId)) {
                await window.switchToSet(currentSetId, true);
            } else {
                await window.switchToSet(allActiveSets[0].id);
            }
        } else {
            allActiveSets = [];
            currentSlides = [];
            currentSetId = null;
            const menuEl = document.getElementById('slideshow-menu');
            if (menuEl) menuEl.classList.add('hidden');
            viewer.innerHTML = '<div class="slide active"><h1>No Active Slides</h1><p>Please log in to admin to set up slides.</p></div>';
        }
    } catch (e) {
        console.error('Error loading slides', e);
    }
}

/**
 * Renders the top slideshow menu tabs if multiple slide sets are active.
 */
function renderSlideshowMenu() {
    const menu = document.getElementById('slideshow-menu');
    if (isKioskMode || !menu) return;
    if (allActiveSets.length <= 1) {
        menu.classList.add('hidden');
        return;
    }
    
    menu.classList.remove('hidden');
    menu.innerHTML = allActiveSets.map(set => `
        <button class="slideshow-tab" id="tab-set-${escapeHtml(set.id)}" data-action="switchToSet" data-id="${escapeHtml(set.id)}">
            <span class="material-symbols-outlined">${escapeHtml(set.icon || 'folder')}</span>
            ${escapeHtml(set.name)}
        </button>
    `).join('');
}

/**
 * Switches the active slide set and renders its slides.
 *
 * @param {number|string} setId - The ID of the set to switch to.
 * @param {boolean} [preserveIndex=false] - Whether to attempt to maintain the current slide index.
 */
window.switchToSet = async function(setId, preserveIndex = false) {
    const set = allActiveSets.find(s => s.id == setId);
    if (!set) return;
    
    currentSetId = setId;
    currentSlides = set.slides || [];
    
    if (!preserveIndex) {
        currentIndex = 0;
    } else {
        const slidesCount = editMode ? currentSlides.length + 1 : currentSlides.length;
        if (currentIndex >= slidesCount) {
            currentIndex = Math.max(0, slidesCount - 1);
        }
    }
    
    // Update tabs
    document.querySelectorAll('.slideshow-tab').forEach(tab => {
        tab.classList.toggle('active', tab.id === `tab-set-${setId}`);
    });

    if (currentSlides.some(s => s.type === 'awards')) {
        await ensureAwardsLoaded();
    }
    if (currentSlides.some(s => s.type === 'map')) {
        await ensureMapLocationsLoaded();
    }
    if (currentSlides.some(s => s.type === 'org_chart')) {
        await ensureOrgChartsLoaded();
    }
    if (currentSlides.some(s => s.type === 'flights')) {
        await ensureFlightsLoaded();
    }
    
    renderAllSlides();
}

/**
 * Renders all slides in the current set to the DOM and sets up the active slide.
 * Appends a dummy slide if edit mode is active.
 */
function renderAllSlides() {
    let slidesToRender = [...currentSlides];
    if (editMode) {
        slidesToRender.push({ isDummy: true, id: 'dummy' });
    }

    renderedSlides = buildRenderedSlideItems(slidesToRender);
    destroyAllMapInstances();

    if (renderedSlides.length === 0) {
        viewer.innerHTML = '<div class="slide active"><h1>No Slides Ready</h1><p>All active slides in this set currently have no scheduled items to display.</p></div>';
    } else {
        viewer.innerHTML = renderedSlides.map(item => item.html).join('');
        mountRenderedMaps(slidesToRender);
    }
    
    // Now trigger async programme fetch
    setTimeout(loadProgrammeSlidesData, DISPLAY_CONFIG.INITIAL_LOAD_DELAY_MS);

    if (renderedSlides.length > 0) {
        // Ensure index is valid
        if (currentIndex >= renderedSlides.length) currentIndex = 0;
        showSlide(currentIndex);
    }
    
    if (!editMode) {
        startCarousel();
    }
}

const leavingCleanupMap = new WeakMap();

/**
 * Cancels any pending outgoing fade-out cleanup on a slide element.
 *
 * @param {HTMLElement|null} slideEl - Target slide element.
 */
function cancelSlideLeaving(slideEl) {
    if (!slideEl) return;
    const pending = leavingCleanupMap.get(slideEl);
    if (pending) {
        clearTimeout(pending.timer);
        slideEl.removeEventListener('transitionend', pending.onEnd);
        leavingCleanupMap.delete(slideEl);
    }
    slideEl.classList.remove('leaving');
}

/**
 * Keeps an outgoing slide's CSS animation running during its 0.5s opacity fade-out
 * so it never snaps back to its rest transform mid-transition.
 *
 * @param {HTMLElement|null} slideEl - Outgoing slide element.
 */
function markSlideLeaving(slideEl) {
    if (!slideEl) return;
    cancelSlideLeaving(slideEl);
    slideEl.classList.add('leaving');

    const cleanup = () => cancelSlideLeaving(slideEl);
    const onEnd = (e) => {
        if (e.target === slideEl && e.propertyName === 'opacity') {
            cleanup();
        }
    };
    const timer = setTimeout(cleanup, 600);
    leavingCleanupMap.set(slideEl, { timer, onEnd });
    slideEl.addEventListener('transitionend', onEnd);
}

/**
 * Sets the active slide by index, updating DOM classes.
 *
 * @param {number} index - The index of the slide to show.
 */
function showSlide(index) {
    const slidesCount = renderedSlides.length;
    if (slidesCount === 0) return;

    if (index >= slidesCount) currentIndex = 0;
    else if (index < 0) currentIndex = slidesCount - 1;
    else currentIndex = index;

    const targetDomId = renderedSlides[currentIndex]?.domId;
    const activeSlide = targetDomId ? document.getElementById(targetDomId) : null;

    if (activeSlide) {
        activeSlide.classList.add('active');
        cancelSlideLeaving(activeSlide);
        refreshActiveMapSize(activeSlide);
    }

    document.querySelectorAll('.slide').forEach((el) => {
        if (el === activeSlide) return;
        if (el.classList.contains('active')) {
            markSlideLeaving(el);
            el.classList.remove('active');
        } else {
            cancelSlideLeaving(el);
        }
    });

    syncSlideImageHydration(viewer, currentIndex, 1);
}

let slideMotionResizeTimer = null;
function scheduleSlideImageMotionSync() {
    if (slideMotionResizeTimer) clearTimeout(slideMotionResizeTimer);
    slideMotionResizeTimer = setTimeout(() => {
        syncAllSlideImageMotions(viewer);
        refreshActiveMapSize();
    }, 150);
}
window.addEventListener('resize', scheduleSlideImageMotionSync);
if (typeof ResizeObserver !== 'undefined' && viewer) {
    const slideViewerResizeObserver = new ResizeObserver(scheduleSlideImageMotionSync);
    slideViewerResizeObserver.observe(viewer);
}

// --- Carousel Controls ---

/**
 * Advances to the next slide.
 */
function nextSlide() {
    showSlide(currentIndex + 1);
    if (!isPaused && !editMode) resetInterval();
}
/**
 * Returns to the previous slide.
 */
function prevSlide() {
    showSlide(currentIndex - 1);
    if (!isPaused && !editMode) resetInterval();
}
/**
 * Syncs slide pan/zoom CSS animation timing on `#slide-viewer` to `INTERVAL_MS`
 * so image motion completes cleanly before the next slide transition.
 */
function syncSlideMotionTiming() {
    if (!viewer) return;
    const { delaySec, durationSec } = computeSlideMotionTiming(INTERVAL_MS / 1000);
    viewer.style.setProperty('--slide-motion-duration', `${durationSec}s`);
    viewer.style.setProperty('--slide-motion-delay', `${delaySec}s`);
}

/**
 * Starts the automatic slideshow carousel if not paused or in edit mode.
 */
function startCarousel() {
    syncSlideMotionTiming();
    if (slideInterval) clearInterval(slideInterval);
    viewer?.classList.toggle('slideshow-paused', isPaused);
    if (!isPaused && !editMode) {
        slideInterval = setInterval(nextSlide, INTERVAL_MS);
        if (btnPausePlay) btnPausePlay.innerHTML = '<span class="material-symbols-outlined">pause</span>';
        if (menuTriggerIcon) menuTriggerIcon.textContent = 'slideshow';
    }
}
/**
 * Resets the slideshow timer interval.
 */
function resetInterval() {
    if (slideInterval) clearInterval(slideInterval);
    if (!isPaused && !editMode) {
        slideInterval = setInterval(nextSlide, INTERVAL_MS);
    }
}
/**
 * Toggles the slideshow pause state and updates UI.
 */
function togglePause() {
    if (editMode) return; // Disable pause/play in edit mode
    isPaused = !isPaused;
    viewer?.classList.toggle('slideshow-paused', isPaused);
    if (isPaused) {
        clearInterval(slideInterval);
        if (btnPausePlay) btnPausePlay.innerHTML = '<span class="material-symbols-outlined">play_arrow</span>';
        if (menuTriggerIcon) menuTriggerIcon.textContent = 'play_circle';
    } else {
        startCarousel();
    }
}

if (btnNext) btnNext.addEventListener('click', nextSlide);
if (btnPrev) btnPrev.addEventListener('click', prevSlide);
if (btnPausePlay) btnPausePlay.addEventListener('click', togglePause);

document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
    if (e.target.closest && e.target.closest('dialog[open]')) return;
    
    if (e.code === 'Space') {
        e.preventDefault();
        togglePause();
    } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        nextSlide();
    } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        prevSlide();
    }
});

const btnLoginTrigger = document.getElementById('btn-login-trigger');
const linkAdmin = document.getElementById('link-admin');

if (btnEditMode) {
    btnEditMode.addEventListener('click', () => {
        if (!editMode) {
            enterEditMode();
        } else {
            exitEditMode();
        }
        btnEditMode.blur();
    });
}

setupKioskExitGesture({
    logoEl: document.getElementById('logo-container'),
    dialogEl: document.getElementById('kiosk-exit-dialog'),
    isKioskActiveFn: () => isKioskModeActive(),
    isGestureAllowedFn: () => !editMode,
    apiFetchFn: apiFetch,
    onEnableSuccess: () => {
        window.location.href = 'index.php?page=displayboard&kiosk=1';
    },
    onExitSuccess: () => {
        window.location.href = 'index.php?page=displayboard';
    },
    onReloadPage: () => window.location.reload()
});

// Load slides on start
loadActiveSet();
updateMonitor.start();


// --- Edit Mode Logic ---

/**
 * Enters edit mode for the slideshow.
 */
function enterEditMode() {
    if (isKioskMode) return;
    editMode = true;
    if (slideInterval) clearInterval(slideInterval);
    if (btnEditMode) {
        btnEditMode.innerHTML = '<span class="material-symbols-outlined">edit_off</span> View';
        btnEditMode.title = "Exit Edit Mode";
    }
    
    // Switch pause icon to paused state for visual feedback
    if (btnPausePlay) {
        btnPausePlay.innerHTML = '<span class="material-symbols-outlined">play_arrow</span>';
        btnPausePlay.style.opacity = '0.3'; // disabled look
        btnPausePlay.style.pointerEvents = 'none';
    }

    renderAllSlides();
}

/**
 * Exits edit mode for the slideshow.
 */
function exitEditMode() {
    editMode = false;
    
    if (btnEditMode) {
        btnEditMode.innerHTML = '<span class="material-symbols-outlined">edit</span> Edit';
        btnEditMode.title = "Edit Mode";
    }
    
    if (btnPausePlay) {
        btnPausePlay.style.opacity = '1';
        btnPausePlay.style.pointerEvents = 'auto';
    }
    isPaused = false;
    viewer?.classList.remove('slideshow-paused');
    
    renderAllSlides();
    startCarousel();
    updateMonitor.checkNow();
}

// --- Inline Editing ---

let currentlyEditing = null;

/**
 * Starts an inline edit session for a specific field on a slide.
 *
 * @param {HTMLElement} container - The container element for the field.
 * @param {number|string} slideId - The ID of the slide being edited.
 * @param {string} field - The field being edited (e.g. 'title', 'body', 'image').
 */
function startEdit(container, slideId, field) {
    if (currentlyEditing) return; // Only edit one thing at a time
    
    if (field === 'image') {
        openGalleryForSlide(slideId);
        return;
    }

    currentlyEditing = { id: slideId, field: field };
    
    const slide = currentSlides.find(s => s.id == slideId);
    const data = JSON.parse(slide.content);
    const value = data[field] || '';
    
    let inputHtml = '';
    if (field === 'title' || field === 'qrData') {
        inputHtml = `<input type="text" id="inline-edit-input" class="inline-edit-text" value="${escapeHtml(value)}" autofocus>`;
    } else if (field === 'description') {
        inputHtml = `<textarea id="inline-edit-input" class="inline-edit-textarea" autofocus>${escapeHtml(value)}</textarea>`;
    } else {
        inputHtml = `<div id="inline-edit-editor" class="inline-edit-div">${value}</div>`;
    }
    
    container.innerHTML = `
        <div class="inline-edit-wrapper">
            ${inputHtml}
            <div class="flex-row gap-sm mt-sm">
                <button class="btn-primary" data-action="saveEdit">Save</button>
                <button class="btn-secondary" data-action="cancelEdit">Cancel</button>
            </div>
        </div>
    `;
    container.onclick = null; // Disable click while editing

    if (field === 'title' || field === 'qrData') {
        const inlineInput = document.getElementById('inline-edit-input');
        if (inlineInput) {
            inlineInput.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') saveEdit(ev);
            });
        }
    }
    
    if (field === 'body') {
        window.inlineQuill = new Quill('#inline-edit-editor', {
            theme: 'snow',
            modules: {
                toolbar: [
                    ['bold', 'italic'],
                    [{ 'header': 1 }, { 'header': 2 }],
                    [{ 'list': 'bullet' }]
                ]
            }
        });
        window.inlineQuill.focus();
    } else {
        window.inlineQuill = null;
    }
}

/**
 * Saves the current inline edit session to the API.
 *
 * @param {Event} e - The DOM event triggering the save.
 */
async function saveEdit(e) {
    e.stopPropagation();
    let newValue;
    if (currentlyEditing.field === 'body') {
        newValue = window.inlineQuill ? window.inlineQuill.root.innerHTML : '';
    } else {
        newValue = document.getElementById('inline-edit-input').value;
    }
    const slide = currentSlides.find(s => s.id == currentlyEditing.id);
    const data = JSON.parse(slide.content);
    
    data[currentlyEditing.field] = newValue;
    
    await updateSlide(slide.id, slide.type, data);
    currentlyEditing = null;
}

/**
 * Cancels the current inline edit session.
 *
 * @param {Event} e - The DOM event triggering the cancel.
 */
function cancelEdit(e) {
    e.stopPropagation();
    currentlyEditing = null;
    renderAllSlides();
}

/**
 * Creates a new slide via the API.
 *
 * @param {string} type - The slide type ('text', 'image', 'programme', 'qr').
 * @param {Object} data - The initial configuration data for the slide.
 */
async function createSlide(type, data) {
    if (!currentSetId) return;
    await apiFetch('api/slides.php?action=create_slide', 'POST', { slide_set_id: currentSetId, type: type, ...data });
    if (type === 'awards') await ensureAwardsLoaded(true);
    await loadActiveSet();
    closeAllModals();
}

/**
 * Updates an existing slide via the API.
 *
 * @param {number|string} id - The ID of the slide.
 * @param {string} type - The slide type.
 * @param {Object} contentObj - The new configuration data for the slide.
 */
async function updateSlide(id, type, contentObj) {
    await apiFetch('api/slides.php?action=update_slide', 'POST', { slide_id: id, type: type, ...contentObj });
    if (type === 'awards') await ensureAwardsLoaded(true);
    await loadActiveSet();
    closeAllModals();
}

/**
 * Deletes a slide via the API after confirmation.
 *
 * @param {number|string} id - The ID of the slide to delete.
 */
async function deleteSlide(id) {
    if (!confirm('Are you sure you want to delete this slide?')) return;
    await apiFetch(`api/slides.php?action=delete_slide&id=${id}`, 'DELETE');
    await loadActiveSet();
}

// --- Reorder Modal ---

/**
 * Opens the slide reordering modal.
 */
function openReorderModal() {
    const list = document.getElementById('reorder-list');
    list.innerHTML = currentSlides.map(s => {
        const title = JSON.parse(s.content).title || 'Untitled Slide';
        const typeIcon = s.type === 'image' ? 'image'
            : (s.type === 'text' ? 'article'
            : (s.type === 'awards' ? 'military_tech'
            : (s.type === 'qr' ? 'qr_code' : 'feed')));
        return `
        <div class="set-item reorder-item reorder-item-flex-start" draggable="true" data-id="${escapeHtml(s.id)}">
            <span class="material-symbols-outlined drag-handle mr-sm">drag_indicator</span>
            <span class="material-symbols-outlined mr-sm icon-muted" title="${escapeHtml(s.type)}">${escapeHtml(typeIcon)}</span>
            <span>${escapeHtml(title)}</span>
        </div>`;
    }).join('');
    
    setupDragAndDrop(list, () => {});
    reorderModal.classList.remove('hidden');
}

document.getElementById('btn-cancel-reorder')?.addEventListener('click', () => {
    reorderModal?.classList.add('hidden');
});

document.getElementById('btn-save-reorder')?.addEventListener('click', async function saveReorder() {
    const ids = Array.from(document.getElementById('reorder-list').children).map(el => el.getAttribute('data-id'));
    await apiFetch('api/slides.php?action=reorder_slides', 'POST', { ordered_ids: ids });
    document.getElementById('reorder-modal')?.classList.add('hidden');
    await loadActiveSet();
});

// --- Image Gallery ---

let galleryPage = 1;
let galleryTargetSlideId = null;

/**
 * Opens the image gallery modal for selecting an image for a slide.
 *
 * @param {number|string} slideId - The ID of the slide requesting the image.
 */
async function openGalleryForSlide(slideId) {
    if (!editMode || isKioskMode) return;
    if (currentlyEditing) return; // block
    galleryTargetSlideId = slideId;
    galleryPage = 1;
    await fetchGallery();
    galleryModal?.classList.remove('hidden');
}

const galleryPagination = document.getElementById('gallery-pagination')
    ? new Pagination('gallery-pagination', (page) => {
        galleryPage = page;
        fetchGallery();
    })
    : null;

let galleryImagesCache = [];
/**
 * Fetches and renders a page of the image gallery.
 */
async function fetchGallery() {
    const data = await apiFetch(`api/images.php?action=list&page=${galleryPage}`);
    
    const grid = document.getElementById('gallery-grid');
    if (data && data.images && grid) {
        galleryImagesCache = data.images;
        grid.innerHTML = data.images.map(img => `
            <div class="gallery-img-container position-relative">
                <img src="${escapeHtml(sanitizeUrl(img.thumb_url))}" class="gallery-img-item" title="${escapeHtml(img.filename)}" data-action="selectGalleryImage" data-url="${escapeHtml(sanitizeUrl(img.url))}" data-focusx="${escapeHtml(img.focus_x ?? 50)}" data-focusy="${escapeHtml(img.focus_y ?? 50)}">
                <button class="focus-target-btn" data-action="openFocusSelector" data-imgid="${escapeHtml(img.id)}" title="Set Focus Point">
                    <span class="material-symbols-outlined font-size-20">center_focus_strong</span>
                </button>
            </div>
        `).join('');
    }
    
    if (galleryPagination) {
        galleryPagination.render(data.page, data.pages);
    }
}

document.getElementById('btn-close-gallery')?.addEventListener('click', () => {
    galleryModal?.classList.add('hidden');
    galleryTargetSlideId = null;
});



document.getElementById('btn-upload-new')?.addEventListener('click', () => {
    if (window.ImageEditor) {
        window.ImageEditor.openNew({
            buttonText: 'Accept Image',
            onAccept: async (updatedImg) => {
                await selectGalleryImage(updatedImg.url, updatedImg.focus_x, updatedImg.focus_y);
            }
        });
    }
});

// Touch Swipe Capabilities
let touchStartX = 0;
let touchEndX = 0;

viewer.addEventListener('touchstart', e => { touchStartX = e.changedTouches[0].screenX; }, {passive: true});
viewer.addEventListener('touchend', e => { touchEndX = e.changedTouches[0].screenX; handleSwipe(); }, {passive: true});

/**
 * Handles swipe gestures to navigate slides when not in edit mode.
 */
function handleSwipe() {
    if (editMode) return; // Disable swipe in edit mode
    const threshold = 50; 
    if (touchEndX < touchStartX - threshold) nextSlide();
    if (touchEndX > touchStartX + threshold) prevSlide();
}

// Initial load


/**
 * Opens the image editor to allow focusing/editing an image from the gallery.
 *
 * @param {number|string} imgId - The ID of the image to edit.
 */
function openFocusSelector(imgId) {
    const img = galleryImagesCache.find(i => i.id == imgId);
    if (!img) return;
    
    if (window.ImageEditor) {
        window.ImageEditor.edit(img, {
            buttonText: 'Accept Image',
            onAccept: async (updatedImg) => {
                // Update local cache
                const index = galleryImagesCache.findIndex(i => i.id == updatedImg.id);
                if (index !== -1) galleryImagesCache[index] = updatedImg;
                
                await selectGalleryImage(updatedImg.url, updatedImg.focus_x, updatedImg.focus_y);
            }
        });
    }
}

/**
 * Selects an image from the gallery and applies it to the target slide.
 *
 * @param {string} url - The URL of the selected image.
 * @param {number} [focusX=50] - The X coordinate percentage for object-position focus.
 * @param {number} [focusY=50] - The Y coordinate percentage for object-position focus.
 */
async function selectGalleryImage(url, focusX = 50, focusY = 50) {
    if (!galleryTargetSlideId) return;
    const slide = currentSlides.find(s => s.id == galleryTargetSlideId);
    const data = JSON.parse(slide.content);
    data.imageUrl = url;
    data.focusX = focusX;
    data.focusY = focusY;
    
    galleryModal.classList.add('hidden');
    await updateSlide(slide.id, slide.type, data);
}

// --- Global Config ---
let PROGRAMME_CONFIG = null;
let globalConfigPromise = null;

/**
 * Determines if a given hex color is light (returns true) or dark (returns false) based on luma.
 *
 * @param {string} hex - The hex color string (e.g. '#ffffff').
 * @returns {boolean}
 */
function isLight(hex) {
    if (!hex) return true;
    let c = hex.substring(1);
    let rgb = parseInt(c, 16);
    let r = (rgb >> 16) & 0xff;
    let g = (rgb >>  8) & 0xff;
    let b = (rgb >>  0) & 0xff;
    let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return luma > 128;
}

/**
 * Loads the global configuration settings (e.g. slide speed) and programme configuration.
 *
 * @returns {Promise<void>} Resolves when both config requests have settled.
 */
function loadGlobalConfig() {
    globalConfigPromise = (async () => {
        try {
            const [globalRes, progRes] = await Promise.allSettled([
                apiFetch('api/settings.php?action=global_config'),
                apiFetch('api/programme.php?action=config')
            ]);

            if (globalRes.status === 'fulfilled' && globalRes.value) {
                const data = globalRes.value;
                if (data.sidebarText) {
                    const sidebarEl = document.querySelector('.swoosh-sidebar-text');
                    if (sidebarEl) sidebarEl.textContent = data.sidebarText;
                }
                if (data.slideSpeed) {
                    INTERVAL_MS = parseInt(data.slideSpeed, 10) * 1000;
                    syncSlideMotionTiming();
                    resetInterval();
                }
            } else if (globalRes.status === 'rejected') {
                console.error('Error loading global config', globalRes.reason);
            }

            if (progRes.status === 'fulfilled' && progRes.value) {
                PROGRAMME_CONFIG = progRes.value;
            } else if (progRes.status === 'rejected') {
                console.error('Error loading programme config', progRes.reason);
            }
        } catch (e) {
            console.error('Error loading global config', e);
        }
    })();
    return globalConfigPromise;
}

// Initialize global config on load
syncSlideMotionTiming();
loadGlobalConfig();

// --- Programme Slide Logic ---
/**
 * Loads and renders data for all active programme slides.
 */
async function loadProgrammeSlidesData() {
    const containers = document.querySelectorAll('.programme-slide-container');
    if (containers.length === 0) return;

    if (!PROGRAMME_CONFIG && globalConfigPromise) {
        await globalConfigPromise;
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
            console.error("loadProgrammeSlidesData error:", e);
            container.innerHTML = `<div class="prog-error-msg"><h2>Error loading programme</h2></div>`;
        }
    }
}

/**
 * Changes the displayed date of a programme slide dynamically without saving to the database.
 * Auto-pauses the slideshow and reverts back after a timeout.
 *
 * @param {HTMLElement} btn - The button element triggered to shift the date.
 * @param {string} targetDate - The target ISO date string.
 */
const shiftProgrammeSlideDate = function(btn, targetDate) {
    const c = btn.closest('.programme-slide-container');
    if (c) {
        c.setAttribute('data-mode', 'specific');
        c.setAttribute('data-date', targetDate);
        c.setAttribute('data-temp-shifted', 'true');
        loadProgrammeSlidesData();
        
        // Pause slideshow if not already paused
        if (typeof isPaused !== 'undefined' && !isPaused) {
            togglePause();
            c.autoPaused = true;
        }
        
        if (c.revertTimeout) clearTimeout(c.revertTimeout);
        c.revertTimeout = setTimeout(() => {
            c.removeAttribute('data-temp-shifted');
            c.setAttribute('data-mode', c.getAttribute('data-orig-mode'));
            c.setAttribute('data-date', c.getAttribute('data-orig-date'));
            loadProgrammeSlidesData();
            
            // Resume if we auto-paused it
            if (c.autoPaused) {
                if (typeof isPaused !== 'undefined' && isPaused) togglePause();
                c.autoPaused = false;
            }
            updateMonitor.checkNow();
        }, DISPLAY_CONFIG.PROGRAMME_REVERT_TIMEOUT_MS);
    }
};

/**
 * Renders the UI for a single programme night into a container.
 *
 * @param {HTMLElement} container - The programme slide container element.
 * @param {Object} data - The data object containing night details, adjacent dates, and month notes.
 */
function renderProgrammeNight(container, data) {
    const night = data.night;
    const dateStr = data.date;
    const prevDate = data.prev_date;
    const nextDate = data.next_date;
    const monthNotes = data.month_notes || data.month_comments || [];

    const slideId = container.getAttribute('data-slide-id');
    const dateFormatted = formatProgrammeDateHeading(dateStr);
    
    let editActionHtml = '';
    if (!isKioskMode && typeof editMode !== 'undefined' && editMode) {
        editActionHtml = `<button class="btn-primary ml-md" data-action="openProgrammeSettings" data-id="${escapeHtml(slideId)}" title="Slide Settings"><span class="material-symbols-outlined">settings</span></button>`;
    }

    let prevBtnHtml = prevDate ? `<button type="button" data-action="shiftProgrammeSlideDate" data-date="${escapeHtml(prevDate)}" class="prog-nav-btn" aria-label="Previous Parade Night" title="Previous Parade Night"><span class="material-symbols-outlined">chevron_left</span></button>` : '';
    let nextBtnHtml = nextDate ? `<button type="button" data-action="shiftProgrammeSlideDate" data-date="${escapeHtml(nextDate)}" class="prog-nav-btn" aria-label="Next Parade Night" title="Next Parade Night"><span class="material-symbols-outlined">chevron_right</span></button>` : '';

    let uniformBadgeHtml = '';
    if (night && night.uniform) {
        let unifStyleStr = "";
        if (PROGRAMME_CONFIG && PROGRAMME_CONFIG.uniforms) {
            const unifObj = PROGRAMME_CONFIG.uniforms.find(u => u.name === night.uniform);
            if (unifObj && unifObj.color) {
                unifStyleStr = ` style="background-color: ${escapeHtml(unifObj.color)}; color: ${isLight(unifObj.color) ? '#000' : '#fff'};"`;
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

    // Tonight's Duties (2-column grid)
    if (night.duty_nco || night.duty_cadet) {
        html += `
        <div class="prog-info-card prog-duties-card">
            <h3><span class="material-symbols-outlined vertical-align-middle" aria-hidden="true">assignment_ind</span> Duties</h3>
            <div class="prog-duties-grid">
                ${night.duty_nco ? `<div class="prog-duty-item"><span class="prog-duty-label">Duty NCO</span> <strong>${escapeHtml(night.duty_nco)}</strong></div>` : ""}
                ${night.duty_cadet ? `<div class="prog-duty-item"><span class="prog-duty-label">Duty Cadet</span> <strong>${escapeHtml(night.duty_cadet)}</strong></div>` : ""}
            </div>
        </div>`;
    }
    
    // Activities
    const orderedClassifications = (Array.isArray(data.classifications) && data.classifications.length > 0)
        ? data.classifications
        : (PROGRAMME_CONFIG && Array.isArray(PROGRAMME_CONFIG.classifications) ? PROGRAMME_CONFIG.classifications : []);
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
            let actStyleStr = "";
            if (PROGRAMME_CONFIG && PROGRAMME_CONFIG.activity_types && row.activity_type) {
                const typeObj = PROGRAMME_CONFIG.activity_types.find(t => t.name === row.activity_type);
                if (typeObj && typeObj.color) {
                    actStyleStr = ` style="background-color: ${escapeHtml(typeObj.color)}; color: ${isLight(typeObj.color) ? '#000' : '#fff'};"`;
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

    // Notes at bottom of card
    if ((night.notes && night.notes.length > 0) || (monthNotes && monthNotes.length > 0)) {
        let notesHtml = '';
        if (night.notes && night.notes.length > 0) {
            notesHtml += night.notes.map(n => typeof n === "string" ? n.trim() : n).filter(n => n).map(n => `<li>${escapeHtml(n)}</li>`).join("");
        }
        if (monthNotes && monthNotes.length > 0) {
            if (notesHtml) notesHtml += `<hr class="prog-notes-divider">`;
            notesHtml += monthNotes.map(n => typeof n === "string" ? n.trim() : n).filter(n => n).map(n => `<li class="italic">${escapeHtml(n)}</li>`).join("");
        }

        if (notesHtml) {
            html += `
            <div class="prog-info-card prog-notes-card">
                <h3><span class="material-symbols-outlined vertical-align-middle" aria-hidden="true">info</span> Notes</h3>
                <ul class="prog-notes-list">${notesHtml}</ul>
            </div>`;
        }
    }
    

    // Duties rendering removed from bottom to avoid duplication
    html += `</div>`; // end flex column
    container.innerHTML = html;
}

/**
 * Returns the native `<dialog id="prog-settings-dialog">` element, creating and wiring it once if missing.
 *
 * @returns {HTMLDialogElement} The programme settings dialog element.
 */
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

        if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
            const isOutside = (e) => {
                const rect = dialog.getBoundingClientRect();
                return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
            };
            let pressedOutside = false;
            dialog.addEventListener('pointerdown', (e) => {
                pressedOutside = isOutside(e);
            });
            dialog.addEventListener('pointerup', (e) => {
                if (pressedOutside && isOutside(e)) {
                    closeProgrammeSettings();
                }
                pressedOutside = false;
            });
        }
    }

    return dialog;
}

/**
 * Closes the programme slide settings dialog.
 */
function closeProgrammeSettings() {
    const dialog = document.getElementById('prog-settings-dialog');
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
        if (dialog.open) dialog.close();
    } else {
        dialog.removeAttribute('open');
    }
}

/**
 * Opens the programme slide settings dialog populated with the target slide's configuration.
 *
 * @param {number|string} slideId - The ID of the programme slide being configured.
 */
function openProgrammeSettings(slideId) {
    const dialog = ensureProgrammeSettingsDialog();
    const slide = currentSlides.find(s => s.id == slideId);
    if (!slide) return;
    const data = JSON.parse(slide.content);
    const normalizedMode = normalizeProgrammeSlideMode(data.mode);

    document.getElementById('prog-slide-id').value = slideId;
    document.getElementById('prog-slide-mode').value = normalizedMode;
    document.getElementById('prog-slide-date').value = data.specificDate || '';
    document.getElementById('prog-slide-date-container').classList.toggle('hidden', normalizedMode !== 'specific');

    if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
    } else {
        dialog.setAttribute('open', '');
    }
}

const saveProgrammeSettings = async function() {
    const slideId = document.getElementById('prog-slide-id').value;
    const mode = normalizeProgrammeSlideMode(document.getElementById('prog-slide-mode').value);
    const specificDate = document.getElementById('prog-slide-date').value;
    
    const slide = currentSlides.find(s => s.id == slideId);
    if (!slide) return;
    const data = JSON.parse(slide.content);
    
    data.mode = mode;
    data.specificDate = mode === 'specific' ? specificDate : '';
    
    await updateSlide(slide.id, slide.type, data);
    closeProgrammeSettings();
};

// --- Awards Slide Configuration Dialog ---
const awardsSlideDialog = document.getElementById('awards-slide-dialog');
if (awardsSlideDialog && typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (ev) => {
        const r = awardsSlideDialog.getBoundingClientRect();
        return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    };
    let pressedOutside = false;
    awardsSlideDialog.addEventListener('pointerdown', (ev) => { pressedOutside = isOutside(ev); });
    awardsSlideDialog.addEventListener('pointerup', (ev) => {
        if (pressedOutside && isOutside(ev)) awardsSlideDialog.close('');
        pressedOutside = false;
    });
}

function populateAwardsDialogCategories(mode, selectedCat = 'all') {
    const catSelect = document.getElementById('awards-slide-category');
    if (!catSelect) return;
    const catOpts = AWARD_CATEGORIES.map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
    if (mode === 'honour' || mode === 'individual') {
        catSelect.innerHTML = `${catOpts}<option value="Special">Special / Other</option>`;
        catSelect.value = selectedCat && selectedCat !== 'all' ? selectedCat : 'DofE';
    } else {
        catSelect.innerHTML = `<option value="all">All Categories</option>${catOpts}`;
        catSelect.value = selectedCat || 'all';
    }
    populateAwardsDialogLevels();
}

function populateAwardsDialogLevels(selectedLevel = '') {
    const catSelect = document.getElementById('awards-slide-category');
    const levelSelect = document.getElementById('awards-slide-level-select');
    const customLevel = document.getElementById('awards-slide-level-custom');
    if (!catSelect || !levelSelect || !customLevel) return;

    const catMeta = AWARD_CATEGORIES.find((c) => c.name === catSelect.value);
    if (catMeta) {
        levelSelect.classList.remove('hidden');
        customLevel.classList.add('hidden');
        levelSelect.innerHTML = catMeta.levels
            .map((l) => `<option value="${escapeHtml(l.label)}">${escapeHtml(l.shortLabel || l.label)}</option>`)
            .join('');
        if (selectedLevel) levelSelect.value = selectedLevel;
    } else {
        levelSelect.classList.add('hidden');
        customLevel.classList.remove('hidden');
        customLevel.value = selectedLevel || customLevel.value;
    }
}

function syncAwardsDialogVisibility() {
    const mode = document.getElementById('awards-slide-mode')?.value || 'recent';
    const timelineVal = document.getElementById('awards-slide-timeline')?.value || '3m';

    document.getElementById('awards-opt-timeline-wrap')?.classList.toggle('hidden', mode === 'individual');
    document.getElementById('awards-opt-since-wrap')?.classList.toggle('hidden', timelineVal !== 'since' || mode === 'individual');
    document.getElementById('awards-opt-category-wrap')?.classList.toggle('hidden', mode === 'summary');
    document.getElementById('awards-opt-toggles-wrap')?.classList.toggle('hidden', mode !== 'honour' && mode !== 'summary');
    document.getElementById('awards-opt-hide-empty-wrap')?.classList.toggle('hidden', mode !== 'summary');
    document.getElementById('awards-opt-individual-wrap')?.classList.toggle('hidden', mode !== 'individual');
}

async function openAwardsSlideDialog(slideId = null) {
    if (!awardsSlideDialog) return;
    await ensureAwardsLoaded();

    const form = document.getElementById('awards-slide-form');
    const modeSelect = document.getElementById('awards-slide-mode');
    const titleInput = document.getElementById('awards-slide-title');
    const timelineSelect = document.getElementById('awards-slide-timeline');
    const sinceInput = document.getElementById('awards-slide-since-date');
    const highestCheck = document.getElementById('awards-slide-highest-only');
    const hideEmptyCheck = document.getElementById('awards-slide-hide-empty');
    const prefillSelect = document.getElementById('awards-slide-prefill');
    const rankSelect = document.getElementById('awards-slide-rank');
    const recipientInput = document.getElementById('awards-slide-recipient');
    const awardedDateInput = document.getElementById('awards-slide-awarded-date');
    const descInput = document.getElementById('awards-slide-description');
    const customLevelInput = document.getElementById('awards-slide-level-custom');

    document.getElementById('awards-slide-id').value = slideId ? String(slideId) : '';

    if (prefillSelect) {
        prefillSelect.innerHTML = `<option value="">-- Choose a saved award to auto-fill --</option>` +
            awardsDataCache.slice(0, 100).map((a, idx) => (
                `<option value="${idx}">${escapeHtml(a.rank)} ${escapeHtml(a.display_name)} — ${escapeHtml(a.category)} (${escapeHtml(a.level)}) [${escapeHtml(a.awarded_date)}]</option>`
            )).join('');
    }

    if (slideId) {
        const slide = currentSlides.find((s) => s.id == slideId);
        const data = slide ? JSON.parse(slide.content) : {};
        const mode = data.mode || 'recent';
        modeSelect.value = mode;
        titleInput.value = data.title || '';
        timelineSelect.value = data.timeline || (mode === 'summary' ? 'all' : '3m');
        sinceInput.value = data.sinceDate || '';
        highestCheck.checked = data.highestOnly !== false;
        hideEmptyCheck.checked = data.hideEmptyCategories !== false;
        populateAwardsDialogCategories(mode, data.category || (mode === 'honour' ? 'DofE' : 'all'));
        populateAwardsDialogLevels(data.level || '');
        rankSelect.value = data.rank || 'Cdt';
        recipientInput.value = data.recipient || '';
        awardedDateInput.value = data.awardedDate || '';
        descInput.value = data.description || '';
    } else {
        form?.reset();
        document.getElementById('awards-slide-id').value = '';
        modeSelect.value = 'recent';
        titleInput.value = 'Recent Cadet Awards';
        timelineSelect.value = '3m';
        highestCheck.checked = true;
        hideEmptyCheck.checked = true;
        customLevelInput.value = '';
        populateAwardsDialogCategories('recent', 'all');
    }

    syncAwardsDialogVisibility();
    if (typeof awardsSlideDialog.showModal === 'function') {
        awardsSlideDialog.showModal();
    } else {
        awardsSlideDialog.setAttribute('open', '');
    }
}

document.getElementById('awards-slide-mode')?.addEventListener('change', (e) => {
    const mode = e.target.value;
    const titleInput = document.getElementById('awards-slide-title');
    const timelineSelect = document.getElementById('awards-slide-timeline');
    if (mode === 'summary') {
        timelineSelect.value = 'all';
        if (!titleInput.value || titleInput.value.startsWith('Recent ') || titleInput.value.includes('Roll of Honour')) {
            titleInput.value = 'Squadron Qualification Summary';
        }
    } else if (mode === 'honour') {
        timelineSelect.value = 'all';
        populateAwardsDialogCategories('honour', 'DofE');
        titleInput.value = 'DofE Roll of Honour';
    } else if (mode === 'recent') {
        timelineSelect.value = '3m';
        populateAwardsDialogCategories('recent', 'all');
        titleInput.value = 'Recent Cadet Awards';
    } else if (mode === 'individual') {
        populateAwardsDialogCategories('individual', 'First Aid');
        titleInput.value = 'Cadet Achievement';
    }
    syncAwardsDialogVisibility();
});

document.getElementById('awards-slide-timeline')?.addEventListener('change', syncAwardsDialogVisibility);
document.getElementById('awards-slide-category')?.addEventListener('change', () => {
    const mode = document.getElementById('awards-slide-mode')?.value;
    const cat = document.getElementById('awards-slide-category')?.value;
    if (mode === 'honour' && cat && cat !== 'all') {
        document.getElementById('awards-slide-title').value = `${cat} Roll of Honour`;
    }
    populateAwardsDialogLevels();
});

document.getElementById('awards-slide-prefill')?.addEventListener('change', (e) => {
    const idx = e.target.value;
    if (idx === '') return;
    const rec = awardsDataCache[Number(idx)];
    if (!rec) return;
    document.getElementById('awards-slide-rank').value = rec.rank || 'Cdt';
    document.getElementById('awards-slide-recipient').value = rec.display_name || '';
    populateAwardsDialogCategories('individual', rec.category || 'Special');
    populateAwardsDialogLevels(rec.level || '');
    document.getElementById('awards-slide-awarded-date').value = rec.awarded_date || '';
    document.getElementById('awards-slide-title').value = `${rec.rank} ${rec.display_name} — ${rec.level}`;
});

document.getElementById('btn-cancel-awards-dialog')?.addEventListener('click', () => {
    awardsSlideDialog?.close('cancel');
});

awardsSlideDialog?.addEventListener('close', () => {
    awardsSlideDialog.returnValue = '';
});

document.getElementById('awards-slide-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const slideId = document.getElementById('awards-slide-id')?.value || '';
    const mode = document.getElementById('awards-slide-mode')?.value || 'recent';
    const category = document.getElementById('awards-slide-category')?.value || 'all';
    const isSpecialCat = category === 'Special';
    const level = isSpecialCat
        ? (document.getElementById('awards-slide-level-custom')?.value.trim() || '')
        : (document.getElementById('awards-slide-level-select')?.value || '');

    let existingData = {};
    if (slideId) {
        const existingSlide = currentSlides.find((s) => s.id == slideId);
        if (existingSlide) existingData = JSON.parse(existingSlide.content);
    }

    const payload = {
        ...existingData,
        mode,
        title: document.getElementById('awards-slide-title')?.value.trim() || 'Cadet Awards',
        timeline: document.getElementById('awards-slide-timeline')?.value || '3m',
        sinceDate: document.getElementById('awards-slide-since-date')?.value || '',
        category: mode === 'summary' ? 'all' : category,
        highestOnly: document.getElementById('awards-slide-highest-only')?.checked !== false,
        hideEmptyCategories: document.getElementById('awards-slide-hide-empty')?.checked !== false,
        rank: document.getElementById('awards-slide-rank')?.value || 'Cdt',
        recipient: document.getElementById('awards-slide-recipient')?.value.trim() || '',
        level,
        awardedDate: document.getElementById('awards-slide-awarded-date')?.value || '',
        description: document.getElementById('awards-slide-description')?.value.trim() || ''
    };

    if (slideId) {
        await updateSlide(slideId, 'awards', payload);
    } else {
        await createSlide('awards', payload);
    }
    awardsSlideDialog?.close('save');
});

// --- Area Map Slide Mounting, Detail Dialog & Settings Dialog ---
const mapSlideDialog = document.getElementById('map-slide-dialog');
const mapDetailDialog = document.getElementById('map-location-detail-dialog');
let mapDetailWasPlaying = false;
let mapPreviewInstance = null;
let mapPreviewMarkersLayer = null;

function mountRenderedMaps(slides) {
    (slides || []).forEach((s) => {
        if (s.type !== 'map') return;
        const slideEl = document.getElementById(`slide-${s.id}`);
        if (!slideEl) return;
        try {
            const data = JSON.parse(s.content || '{}');
            mountMapSlide(slideEl, s, data, mapLocationsCache, {
                onMarkerClick: openMapLocationDetailDialog
            });
        } catch (e) {
            console.error('Failed to mount map slide', s.id, e);
        }
    });
}

function openMapLocationDetailDialog(loc) {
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

    mapDetailWasPlaying = !isPaused && !editMode;
    if (mapDetailWasPlaying && slideInterval) {
        clearInterval(slideInterval);
        slideInterval = null;
    }
    if (!mapDetailDialog.open) {
        mapDetailDialog.showModal();
    }
}

document.getElementById('btn-close-map-detail')?.addEventListener('click', () => {
    mapDetailDialog?.close('close');
});

mapDetailDialog?.addEventListener('close', () => {
    if (mapDetailWasPlaying && !isPaused && !editMode) {
        startCarousel();
    }
    mapDetailWasPlaying = false;
});

function getCheckedMapDialogLocationIds() {
    const checkboxes = document.querySelectorAll('#map-slide-locations-list input[type="checkbox"]:checked');
    return Array.from(checkboxes).map((cb) => parseInt(cb.value, 10)).filter((id) => id > 0);
}

function refreshMapDialogPreviewPins() {
    if (!mapPreviewInstance || typeof window.L === 'undefined') return;
    if (!mapPreviewMarkersLayer) {
        mapPreviewMarkersLayer = window.L.layerGroup().addTo(mapPreviewInstance);
    }
    mapPreviewMarkersLayer.clearLayers();
    const checkedIds = getCheckedMapDialogLocationIds();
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

function initMapDialogPreview(initialData) {
    const previewEl = document.getElementById('map-slide-preview');
    if (!previewEl || typeof window.L === 'undefined') return;

    if (!mapPreviewInstance) {
        mapPreviewInstance = window.L.map(previewEl, {
            center: [DEFAULT_MAP_CENTRE.lat, DEFAULT_MAP_CENTRE.lng],
            zoom: DEFAULT_MAP_CENTRE.zoom
        });
        const voyager = window.L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap &copy; CARTO'
        });
        voyager.on('tileerror', () => {
            if (!mapPreviewInstance._osmFallbackAdded) {
                mapPreviewInstance._osmFallbackAdded = true;
                window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                    maxZoom: 19,
                    attribution: '&copy; OpenStreetMap'
                }).addTo(mapPreviewInstance);
            }
        });
        voyager.addTo(mapPreviewInstance);
    }

    refreshMapDialogPreviewPins();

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

async function openMapSlideDialog(slideId = null) {
    if (!mapSlideDialog) return;
    await ensureMapLocationsLoaded();

    const existingSlide = slideId ? currentSlides.find((s) => s.id == slideId) : null;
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

    if (!mapSlideDialog.open) {
        mapSlideDialog.showModal();
    }
    initMapDialogPreview(data);
}

document.getElementById('map-slide-locations-list')?.addEventListener('change', () => {
    refreshMapDialogPreviewPins();
});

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
    refreshMapDialogPreviewPins();
});

document.getElementById('btn-map-fit-selected')?.addEventListener('click', () => {
    if (!mapPreviewInstance) return;
    const checkedIds = getCheckedMapDialogLocationIds();
    const selected = selectSlideLocations(mapLocationsCache, checkedIds);
    const auto = computeBoundsFromLocations(selected);
    if (auto) {
        mapPreviewInstance.fitBounds([[auto.south, auto.west], [auto.north, auto.east]], { animate: false });
    }
});

document.getElementById('btn-cancel-map-dialog')?.addEventListener('click', () => {
    mapSlideDialog?.close('cancel');
});

document.getElementById('map-slide-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const slideId = document.getElementById('map-slide-id')?.value || '';
    const title = document.getElementById('map-slide-title')?.value.trim() || 'Area Map';
    const locationIds = getCheckedMapDialogLocationIds();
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
    mapSlideDialog?.close('save');
});

// --- Org Chart Slide Settings Dialog ---
const orgChartSlideDialog = document.getElementById('org-chart-slide-dialog');

async function openOrgChartSlideDialog(slideId = null) {
    if (!orgChartSlideDialog) return;
    await ensureOrgChartsLoaded();

    const selectEl = document.getElementById('org-chart-slide-select');
    const titleEl = document.getElementById('org-chart-slide-title');
    document.getElementById('org-chart-slide-id').value = slideId ? String(slideId) : '';

    if (selectEl) {
        if (orgChartsCache.length === 0) {
            selectEl.innerHTML = '<option value="">No org charts created yet (add in Admin -> Squadron -> Org Charts)</option>';
        } else {
            selectEl.innerHTML = orgChartsCache.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
        }
    }

    if (slideId) {
        const slide = currentSlides.find((s) => s.id == slideId);
        const data = slide ? JSON.parse(slide.content || '{}') : {};
        if (selectEl && data.orgChartId) selectEl.value = String(data.orgChartId);
        if (titleEl) titleEl.value = data.title || '';
    } else if (titleEl) {
        titleEl.value = '';
    }

    if (!orgChartSlideDialog.open) {
        orgChartSlideDialog.showModal();
    }
}

document.getElementById('btn-cancel-org-chart-dialog')?.addEventListener('click', () => {
    orgChartSlideDialog?.close('cancel');
});

document.getElementById('org-chart-slide-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const slideId = document.getElementById('org-chart-slide-id')?.value || '';
    const orgChartId = parseInt(document.getElementById('org-chart-slide-select')?.value || '0', 10);
    if (!orgChartId) return;

    const payload = {
        orgChartId,
        title: document.getElementById('org-chart-slide-title')?.value.trim() || ''
    };
    if (slideId) {
        await updateSlide(slideId, 'org_chart', payload);
    } else {
        await createSlide('org_chart', payload);
    }
    orgChartSlideDialog?.close('save');
});

// --- Flights Slide Settings Dialog ---
const flightsSlideDialog = document.getElementById('flights-slide-dialog');

function openFlightsSlideDialog(slideId = null) {
    if (!flightsSlideDialog) return;
    document.getElementById('flights-slide-id').value = slideId ? String(slideId) : '';
    const titleEl = document.getElementById('flights-slide-title');
    const layoutEl = document.getElementById('flights-slide-layout');
    const countsEl = document.getElementById('flights-slide-show-counts');

    if (slideId) {
        const slide = currentSlides.find((s) => s.id == slideId);
        const data = slide ? JSON.parse(slide.content || '{}') : {};
        if (titleEl) titleEl.value = data.title || 'Squadron Flights';
        if (layoutEl) layoutEl.value = data.layout === 'per_flight' ? 'per_flight' : 'board';
        if (countsEl) countsEl.checked = data.showCounts !== false;
    } else {
        if (titleEl) titleEl.value = 'Squadron Flights';
        if (layoutEl) layoutEl.value = 'board';
        if (countsEl) countsEl.checked = true;
    }

    if (!flightsSlideDialog.open) {
        flightsSlideDialog.showModal();
    }
}

document.getElementById('btn-cancel-flights-dialog')?.addEventListener('click', () => {
    flightsSlideDialog?.close('cancel');
});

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
    flightsSlideDialog?.close('save');
});

// Global Event Delegation
document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;

    const action = target.getAttribute('data-action');
    if (action === 'createNewSlide') {
        const type = target.getAttribute('data-type');
        if (type === 'programme') {
            createSlide(type, { mode: 'next', title: 'Training Programme' });
        } else {
            createSlide(type, {});
        }
    } else if (action === 'openNewAwardsDialog') {
        openAwardsSlideDialog(null);
    } else if (action === 'openAwardsSettings') {
        openAwardsSlideDialog(target.getAttribute('data-id'));
    } else if (action === 'openNewMapDialog') {
        openMapSlideDialog(null);
    } else if (action === 'openMapSettings') {
        openMapSlideDialog(target.getAttribute('data-id'));
    } else if (action === 'openNewOrgChartDialog') {
        openOrgChartSlideDialog(null);
    } else if (action === 'openOrgChartSettings') {
        openOrgChartSlideDialog(target.getAttribute('data-id'));
    } else if (action === 'openNewFlightsDialog') {
        openFlightsSlideDialog(null);
    } else if (action === 'openFlightsSettings') {
        openFlightsSlideDialog(target.getAttribute('data-id'));
    } else if (action === 'previewAwardsPage') {
        const id = String(target.getAttribute('data-id'));
        const delta = parseInt(target.getAttribute('data-delta') || '0', 10);
        const slide = currentSlides.find((s) => String(s.id) === id);
        if (slide) {
            const data = JSON.parse(slide.content);
            const total = slide.type === 'flights'
                ? buildFlightsSlidePages(slide, data, flightsDataCache, { editMode }).pages.length
                : buildAwardsSlidePages(slide, data, awardsDataCache, { editMode }).pages.length;
            const cur = editPreviewPageMap.get(id) || 0;
            editPreviewPageMap.set(id, (cur + delta + total) % total);
            renderAllSlides();
        }
    } else if (action === 'startEdit') {
        startEdit(target, target.getAttribute('data-id'), target.getAttribute('data-field'));
    } else if (action === 'openReorderModal') {
        openReorderModal();
    } else if (action === 'deleteSlide') {
        deleteSlide(target.getAttribute('data-id'));
    } else if (action === 'switchToSet') {
        switchToSet(target.getAttribute('data-id'));
    } else if (action === 'saveEdit') {
        saveEdit(e);
    } else if (action === 'cancelEdit') {
        cancelEdit(e);
    } else if (action === 'selectGalleryImage') {
        selectGalleryImage(
            target.getAttribute('data-url'),
            parseFloat(target.getAttribute('data-focusx') || 50),
            parseFloat(target.getAttribute('data-focusy') || 50)
        );
    } else if (action === 'openFocusSelector') {
        openFocusSelector(target.getAttribute('data-imgid'));
    } else if (action === 'openProgrammeSettings') {
        openProgrammeSettings(target.getAttribute('data-id'));
    } else if (action === 'shiftProgrammeSlideDate') {
        shiftProgrammeSlideDate(target, target.getAttribute('data-date'));
    } else if (action === 'closeProgrammeSettings') {
        closeProgrammeSettings();
    } else if (action === 'saveProgrammeSettings') {
        saveProgrammeSettings();
    }
});
