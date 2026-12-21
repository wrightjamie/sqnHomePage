import { apiFetch } from "./api.js";
import { Auth } from "./auth.js";
import { escapeHtml } from "./utils/sanitize.js";
import { closeModal } from "./utils/modal.js";
import { isKioskModeActive, setupKioskExitGesture } from "./utils/kiosk.js";
import {
    computeSlideMotionTiming,
    createDisplayboardUpdateMonitor,
    syncAllSlideImageMotions,
    syncSlideImageHydration
} from "./utils/displayboard-sync.js";
import { createInlineEditor } from "./displayboard/editors/inline-editor.js";
import { createReorderModal } from "./displayboard/editors/reorder-modal.js";
import { openGalleryForImageSlide } from "./displayboard/slides/image-slide.js";
import { createProgrammeSlideController } from "./displayboard/slides/programme-slide.js";
import { createAwardsSlideController } from "./displayboard/slides/awards-slide.js";
import {
    createMapSlideController,
    destroyAllMapInstances,
    refreshActiveMapSize
} from "./displayboard/slides/map-slide.js";
import { createOrgChartSlideController } from "./displayboard/slides/org-chart-slide.js";
import { createFlightsSlideController } from "./displayboard/slides/flights-slide.js";
import { createSlideRegistry } from "./displayboard/registry.js";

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

// Runtime State
let allActiveSets = [];
let currentSlides = [];
let renderedSlides = [];
const editPreviewPageMap = new Map();
let currentIndex = 0;
let slideInterval = null;
let isPaused = false;
let editMode = false;
let currentSetId = null;
let INTERVAL_MS = DISPLAY_CONFIG.DEFAULT_INTERVAL_MS;
let PROGRAMME_CONFIG = null;
let globalConfigPromise = null;

// DOM Elements
const viewer = document.getElementById('slide-viewer');
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');
const btnPausePlay = document.getElementById('btn-pause-play');
const menuTriggerIcon = document.querySelector('.expandable-menu-trigger span');
const btnEditMode = document.getElementById('btn-edit-mode');
const loginModal = document.getElementById('login-modal');
const galleryModal = document.getElementById('gallery-modal');
const reorderModalEl = document.getElementById('reorder-modal');

/**
 * Closes all open modals/dialogs on the displayboard.
 */
function closeAllModals() {
    [
        loginModal,
        galleryModal,
        reorderModalEl,
        document.getElementById('prog-settings-dialog'),
        document.getElementById('awards-slide-dialog'),
        document.getElementById('map-slide-dialog'),
        document.getElementById('org-chart-slide-dialog'),
        document.getElementById('flights-slide-dialog')
    ].forEach((m) => closeModal(m));
}

// --- Slide Type Controllers & Registry ---
const awardsCtrl = createAwardsSlideController({
    getSlides: () => currentSlides,
    createSlide,
    updateSlide
});

const mapCtrl = createMapSlideController({
    getSlides: () => currentSlides,
    createSlide,
    updateSlide,
    isPaused: () => isPaused,
    isEditMode: () => editMode,
    pauseForDetail: () => {
        if (slideInterval) {
            clearInterval(slideInterval);
            slideInterval = null;
        }
    },
    resumeAfterDetail: () => startCarousel()
});

const orgChartCtrl = createOrgChartSlideController({
    getSlides: () => currentSlides,
    createSlide,
    updateSlide
});

const flightsCtrl = createFlightsSlideController({
    getSlides: () => currentSlides,
    createSlide,
    updateSlide
});

const slideRegistry = createSlideRegistry({
    awards: awardsCtrl,
    map: mapCtrl,
    orgChart: orgChartCtrl,
    flights: flightsCtrl
});

const updateMonitor = createDisplayboardUpdateMonitor({
    fetchUpdatesFn: () => apiFetch('api/slides.php?action=check_updates', 'GET', null, { silent: true }),
    shouldDeferFn: () => editMode || Boolean(document.querySelector('dialog[open], .modal:not(.hidden), .programme-slide-container[data-temp-shifted="true"]')),
    pollIntervalMs: DISPLAY_CONFIG.UPDATE_POLL_INTERVAL_MS,
    onAssetVersionChanged: () => window.location.reload(),
    onContentUpdated: () => Promise.all([
        loadGlobalConfig(),
        awardsCtrl.ensureLoaded(true),
        mapCtrl.ensureLoaded(true),
        orgChartCtrl.ensureLoaded(true),
        flightsCtrl.ensureLoaded(true)
    ]).then(() => loadActiveSet()),
    onDayRolledOver: () => programmeCtrl.loadProgrammeSlidesData()
});

const programmeCtrl = createProgrammeSlideController({
    getProgrammeConfig: () => PROGRAMME_CONFIG,
    getGlobalConfigPromise: () => globalConfigPromise,
    isKioskMode,
    isEditMode: () => editMode,
    isPaused: () => isPaused,
    togglePause: () => togglePause(),
    getSlides: () => currentSlides,
    updateSlide,
    updateMonitor,
    revertTimeoutMs: DISPLAY_CONFIG.PROGRAMME_REVERT_TIMEOUT_MS
});

const inlineEditor = createInlineEditor({
    getSlides: () => currentSlides,
    updateSlide,
    renderAllSlides,
    openGalleryForSlide: async (slideId) => {
        if (!editMode || isKioskMode || inlineEditor.isEditing()) return;
        await openGalleryForImageSlide({
            slideId,
            getSlides: () => currentSlides,
            updateSlide
        });
    }
});

const reorderModal = createReorderModal({
    getSlides: () => currentSlides,
    onSaved: () => loadActiveSet()
});

// --- Slide CRUD ---

async function createSlide(type, data) {
    if (!currentSetId) return;
    await apiFetch('api/slides.php?action=create_slide', 'POST', { slide_set_id: currentSetId, type, ...data });
    const entry = slideRegistry[type];
    if (entry?.ensureData) await entry.ensureData(true);
    await loadActiveSet();
    closeAllModals();
}

async function updateSlide(id, type, contentObj) {
    await apiFetch('api/slides.php?action=update_slide', 'POST', { slide_id: id, type, ...contentObj });
    const entry = slideRegistry[type];
    if (entry?.ensureData) await entry.ensureData(true);
    await loadActiveSet();
    closeAllModals();
}

async function deleteSlide(id) {
    if (!confirm('Are you sure you want to delete this slide?')) return;
    await apiFetch(`api/slides.php?action=delete_slide&id=${id}`, 'DELETE');
    await loadActiveSet();
}

// --- Rendering Helpers ---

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

function renderSlideToolbar(slide) {
    if (!editMode) return '';
    const settingsAction = slideRegistry[slide.type]?.settingsAction;
    const settingsBtn = settingsAction
        ? `<button class="btn-primary" data-action="${settingsAction}" data-id="${escapeHtml(slide.id)}" title="Slide Settings"><span class="material-symbols-outlined">tune</span></button>`
        : '';
    return `
        <div class="edit-toolbar">
            ${settingsBtn}
            <button class="btn-secondary" data-action="openReorderModal" title="Reorder Slides"><span class="material-symbols-outlined">format_list_numbered</span></button>
            <button class="btn-primary" data-action="deleteSlide" data-id="${escapeHtml(slide.id)}" title="Delete Slide"><span class="material-symbols-outlined">delete</span></button>
        </div>`;
}

function renderSlide(slide) {
    if (slide.isDummy) return renderDummySlide();

    try {
        const data = JSON.parse(slide.content);
        const entry = slideRegistry[slide.type];
        const toolbarHtml = renderSlideToolbar(slide);

        if (entry?.renderFull) {
            return `
                <div class="slide" id="slide-${slide.id}">
                    ${toolbarHtml}
                    ${entry.renderFull(slide, data, { editMode })}
                </div>`;
        }

        const titleHtml = renderSlideTitle(slide, data);
        const content = entry?.renderContent
            ? entry.renderContent(slide, data, titleHtml, { editMode })
            : '';

        return `
            <div class="slide" id="slide-${slide.id}">
                ${toolbarHtml}
                ${content}
            </div>`;
    } catch (e) {
        return `<div class="slide" id="slide-${slide.id}"><h1>Error parsing slide</h1></div>`;
    }
}

function buildRenderedSlideItems(slidesToProcess) {
    const output = [];

    for (const slide of slidesToProcess) {
        if (slide.isDummy) {
            output.push({ domId: 'slide-dummy', html: renderDummySlide() });
            continue;
        }

        const entry = slideRegistry[slide.type];
        if (!entry?.isMultiPage) {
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

        const built = entry.buildPages(slide, data, { editMode });

        if (!editMode) {
            if (built.skipInPlayback) continue;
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
                ? `<div class="awards-edit-skip-banner"><span class="material-symbols-outlined">visibility_off</span> 0 matching items — skipped during playback</div>`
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
                    </div>`
            });
        }
    }

    return output;
}

// --- Active Set & Slideshow Lifecycle ---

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
            if (currentSetId && allActiveSets.find((s) => s.id == currentSetId)) {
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

function renderSlideshowMenu() {
    const menu = document.getElementById('slideshow-menu');
    if (isKioskMode || !menu) return;
    if (allActiveSets.length <= 1) {
        menu.classList.add('hidden');
        return;
    }

    menu.classList.remove('hidden');
    menu.innerHTML = allActiveSets.map((set) => `
        <button class="slideshow-tab" id="tab-set-${escapeHtml(set.id)}" data-action="switchToSet" data-id="${escapeHtml(set.id)}">
            <span class="material-symbols-outlined">${escapeHtml(set.icon || 'folder')}</span>
            ${escapeHtml(set.name)}
        </button>
    `).join('');
}

window.switchToSet = async function(setId, preserveIndex = false) {
    const set = allActiveSets.find((s) => s.id == setId);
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

    document.querySelectorAll('.slideshow-tab').forEach((tab) => {
        tab.classList.toggle('active', tab.id === `tab-set-${setId}`);
    });

    const uniqueTypes = new Set(currentSlides.map((s) => s.type));
    const preloadTasks = [];
    for (const type of uniqueTypes) {
        const entry = slideRegistry[type];
        if (entry?.ensureData) {
            preloadTasks.push(entry.ensureData(false));
        }
    }
    if (preloadTasks.length > 0) {
        await Promise.all(preloadTasks);
    }

    renderAllSlides();
};

function renderAllSlides() {
    const slidesToRender = [...currentSlides];
    if (editMode) {
        slidesToRender.push({ isDummy: true, id: 'dummy' });
    }

    renderedSlides = buildRenderedSlideItems(slidesToRender);
    destroyAllMapInstances();

    if (renderedSlides.length === 0) {
        viewer.innerHTML = '<div class="slide active"><h1>No Slides Ready</h1><p>All active slides in this set currently have no scheduled items to display.</p></div>';
    } else {
        viewer.innerHTML = renderedSlides.map((item) => item.html).join('');
        mapCtrl.mountMaps(slidesToRender);
    }

    setTimeout(() => programmeCtrl.loadProgrammeSlidesData(), DISPLAY_CONFIG.INITIAL_LOAD_DELAY_MS);

    if (renderedSlides.length > 0) {
        if (currentIndex >= renderedSlides.length) currentIndex = 0;
        showSlide(currentIndex);
    }

    if (!editMode) {
        startCarousel();
    }
}

// --- Transitions & Carousel ---

const leavingCleanupMap = new WeakMap();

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

function nextSlide() {
    showSlide(currentIndex + 1);
    if (!isPaused && !editMode) resetInterval();
}

function prevSlide() {
    showSlide(currentIndex - 1);
    if (!isPaused && !editMode) resetInterval();
}

function syncSlideMotionTiming() {
    if (!viewer) return;
    const { delaySec, durationSec } = computeSlideMotionTiming(INTERVAL_MS / 1000);
    viewer.style.setProperty('--slide-motion-duration', `${durationSec}s`);
    viewer.style.setProperty('--slide-motion-delay', `${delaySec}s`);
}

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

function resetInterval() {
    if (slideInterval) clearInterval(slideInterval);
    if (!isPaused && !editMode) {
        slideInterval = setInterval(nextSlide, INTERVAL_MS);
    }
}

function togglePause() {
    if (editMode) return;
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

// Touch Swipe Capabilities
let touchStartX = 0;
let touchEndX = 0;
viewer?.addEventListener('touchstart', (e) => { touchStartX = e.changedTouches[0].screenX; }, { passive: true });
viewer?.addEventListener('touchend', (e) => {
    touchEndX = e.changedTouches[0].screenX;
    if (editMode) return;
    const threshold = 50;
    if (touchEndX < touchStartX - threshold) nextSlide();
    if (touchEndX > touchStartX + threshold) prevSlide();
}, { passive: true });

// --- Edit Mode ---

function enterEditMode() {
    if (isKioskMode) return;
    editMode = true;
    if (slideInterval) clearInterval(slideInterval);
    if (btnEditMode) {
        btnEditMode.innerHTML = '<span class="material-symbols-outlined">edit_off</span> View';
        btnEditMode.title = 'Exit Edit Mode';
    }
    if (btnPausePlay) {
        btnPausePlay.innerHTML = '<span class="material-symbols-outlined">play_arrow</span>';
        btnPausePlay.style.opacity = '0.3';
        btnPausePlay.style.pointerEvents = 'none';
    }
    renderAllSlides();
}

function exitEditMode() {
    editMode = false;
    if (btnEditMode) {
        btnEditMode.innerHTML = '<span class="material-symbols-outlined">edit</span> Edit';
        btnEditMode.title = 'Edit Mode';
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

if (btnEditMode) {
    btnEditMode.addEventListener('click', () => {
        if (!editMode) enterEditMode();
        else exitEditMode();
        btnEditMode.blur();
    });
}

// --- Global Config ---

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

// --- Global Event Delegation ---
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
        awardsCtrl.openDialog(null);
    } else if (action === 'openAwardsSettings') {
        awardsCtrl.openDialog(target.getAttribute('data-id'));
    } else if (action === 'openNewMapDialog') {
        mapCtrl.openDialog(null);
    } else if (action === 'openMapSettings') {
        mapCtrl.openDialog(target.getAttribute('data-id'));
    } else if (action === 'openNewOrgChartDialog') {
        orgChartCtrl.openDialog(null);
    } else if (action === 'openOrgChartSettings') {
        orgChartCtrl.openDialog(target.getAttribute('data-id'));
    } else if (action === 'openNewFlightsDialog') {
        flightsCtrl.openDialog(null);
    } else if (action === 'openFlightsSettings') {
        flightsCtrl.openDialog(target.getAttribute('data-id'));
    } else if (action === 'previewAwardsPage') {
        const id = String(target.getAttribute('data-id'));
        const delta = parseInt(target.getAttribute('data-delta') || '0', 10);
        const slide = currentSlides.find((s) => String(s.id) === id);
        const entry = slide ? slideRegistry[slide.type] : null;
        if (slide && entry?.buildPages) {
            const data = JSON.parse(slide.content);
            const total = entry.buildPages(slide, data, { editMode }).pages.length;
            const cur = editPreviewPageMap.get(id) || 0;
            editPreviewPageMap.set(id, (cur + delta + total) % total);
            renderAllSlides();
        }
    } else if (action === 'startEdit') {
        inlineEditor.startEdit(target, target.getAttribute('data-id'), target.getAttribute('data-field'));
    } else if (action === 'openReorderModal') {
        reorderModal.open();
    } else if (action === 'deleteSlide') {
        deleteSlide(target.getAttribute('data-id'));
    } else if (action === 'switchToSet') {
        window.switchToSet(target.getAttribute('data-id'));
    } else if (action === 'saveEdit') {
        inlineEditor.saveEdit(e);
    } else if (action === 'cancelEdit') {
        inlineEditor.cancelEdit(e);
    } else if (action === 'openProgrammeSettings') {
        programmeCtrl.openSettings(target.getAttribute('data-id'));
    } else if (action === 'shiftProgrammeSlideDate') {
        programmeCtrl.shiftProgrammeSlideDate(target, target.getAttribute('data-date'));
    } else if (action === 'closeProgrammeSettings') {
        programmeCtrl.closeSettings();
    } else if (action === 'saveProgrammeSettings') {
        programmeCtrl.saveSettings();
    }
});

// --- Boot ---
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

syncSlideMotionTiming();
loadGlobalConfig();
loadActiveSet();
updateMonitor.start();
