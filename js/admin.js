import { apiFetch } from "./api.js";
import { Auth } from "./auth.js";
import { Toast } from "./components/Toast.js";
import { Pagination } from "./components/Pagination.js";
import { setupDragAndDrop } from "./utils/dragDrop.js";
import { escapeHtml as sanitizeEscapeHtml, sanitizeUrl } from "./utils/sanitize.js";
import { initMapLocationsAdmin, refreshMapLocationsAdmin } from "./admin/squadron-maps-admin.js";
import { initOrgChartsAdmin, refreshOrgChartsAdmin } from "./admin/squadron-org-charts-admin.js";
import { initFlightsAdmin, refreshFlightsAdmin } from "./admin/squadron-flights-admin.js";
import {
    DEFAULT_STAFF_RANKS,
    escapeHtml,
    formatPersonnelName,
    renderEditableTextButton,
    bindEditableTextButton,
    createProgrammeRenameDialog,
    createRoleDeleteDialog,
    renderRolesMatrixTable,
    PersonnelManager
} from "./utils/programme-settings-editor.js";
import { isLocalStorageKioskEnabled, setLocalStorageKiosk } from "./utils/kiosk.js";
import { AWARD_CATEGORIES, getBadgeMeta } from "./utils/awards-catalogue.js";
import { parseDashyCsv, combineDashyCsvResults } from "./utils/dashy-csv-parser.js";
import {
    downloadJsonFile,
    getExportDateStamp,
    openDataImportDialog
} from "./utils/data-transfer.js";


// js/admin.js

// Generic list renderer
function renderList(containerId, items, config) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    if (!items) return;

    items.forEach((item, i) => {
        const div = document.createElement('div');
        div.className = 'set-item reorder-item';
        div.draggable = true;
        div.dataset.id = i;

        // Start common HTML
        let html = `<div class="flex-row align-center flex-1 gap-sm">
                    <span class="material-symbols-outlined drag-handle" title="Drag to reorder">drag_indicator</span>`;

        html += config.renderInner(item, i);

        html += `</div>`;

        if (!config.hideRemove) {
            html += `<button type="button" class="btn btn-remove btn-remove-item" data-index="${i}" title="Remove" aria-label="Remove"><span class="material-symbols-outlined">delete</span></button>`;
        }

        div.innerHTML = html;

        // Bind edit events
        if (config.bindEvents) config.bindEvents(div, item, i);

        // Bind remove
        if (!config.hideRemove) {
            div.querySelector('.btn-remove').addEventListener('click', () => config.onRemove(i));
        }

        container.appendChild(div);
    });

    setupDragAndDrop(container, (newOrder) => {
        config.onReorder(newOrder.map(oldIdx => items[oldIdx]));
    });
}

function editableColorBinding(el, selector, onSave) {
    const colorBox = el.querySelector(selector);
    if(!colorBox) return;

    colorBox.style.cursor = 'pointer';
    colorBox.title = 'Click to edit color';
    colorBox.innerHTML = ''; // clear any existing

    const input = document.createElement('input');
    input.type = 'color';
    input.value = rgbToHex(colorBox.style.backgroundColor);
    input.setAttribute('list', 'brand-colors'); // Include brand colors datalist

    // Fill the parent so clicks hit the input natively
    input.style.position = 'absolute';
    input.style.top = '0';
    input.style.left = '0';
    input.style.opacity = '0';
    input.style.width = '100%';
    input.style.height = '100%';
    input.style.border = 'none';
    input.style.padding = '0';
    input.style.margin = '0';
    input.style.cursor = 'pointer';

    input.addEventListener('input', () => {
        colorBox.style.backgroundColor = input.value;
    });
    input.addEventListener('change', () => {
        onSave(input.value);
    });

    colorBox.appendChild(input);
}

function rgbToHex(rgb) {
    const match = rgb.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
    if (!match) return rgb; // might already be hex
    return "#" + match.slice(1).map(n => parseInt(n).toString(16).padStart(2, '0')).join('');
}

const ADMIN_CONFIG = {
    BUTTON_RESET_TIMEOUT_MS: 2000
};

document.addEventListener('DOMContentLoaded', () => {
    const loginSection = document.getElementById('login-section');
    const adminSection = document.getElementById('admin-section');
    const loginForm = document.getElementById('login-form');
    const btnLogout = document.getElementById('btn-admin-logout');

    const setsList = document.getElementById('sets-list');
    const createSetForm = document.getElementById('create-set-form');


    let currentUserPermissions = [];

    async function checkAuth() {
        try {
            const res = await apiFetch('api/auth.php?action=status');
            const headerTitle = document.getElementById('header-title');
            if (res && res.logged_in) {
                currentUserPermissions = res.permissions || [];
                loginSection.classList.add('hidden');
                adminSection.classList.remove('hidden');
                if (headerTitle) headerTitle.textContent = 'Admin';
                const slidesTabBtn = document.getElementById('tab-btn-slides');
                const imagesTabBtn = document.getElementById('tab-btn-images');
                const progTabBtn = document.getElementById('tab-btn-programme');
                const settingsTabBtn = document.getElementById('tab-btn-settings');

                const canEditSlides = currentUserPermissions.includes('edit_slides');
                if (slidesTabBtn) slidesTabBtn.classList.toggle('hidden', !canEditSlides);
                if (imagesTabBtn) imagesTabBtn.classList.toggle('hidden', !canEditSlides);
                if (progTabBtn) progTabBtn.classList.toggle('hidden', !currentUserPermissions.includes('edit_programme'));
                if (settingsTabBtn) settingsTabBtn.classList.toggle('hidden', !currentUserPermissions.includes('manage_settings'));

                if (canEditSlides) {
                    loadSets();
                }

                const awardsTabBtn = document.getElementById('tab-btn-awards');
                if (awardsTabBtn) {
                    if (currentUserPermissions.includes('edit_awards')) {
                        awardsTabBtn.classList.remove('hidden');
                        initAwardsAdmin();
                    } else {
                        awardsTabBtn.classList.add('hidden');
                    }
                }

                const canEditSquadron = currentUserPermissions.includes('edit_squadron_info');
                const canEditFlights = currentUserPermissions.includes('edit_flights');
                const sqnTabBtn = document.getElementById('tab-btn-squadron');
                const mapSubBtn = document.getElementById('subtab-btn-map-locations');
                const orgSubBtn = document.getElementById('subtab-btn-org-charts');
                const flightsSubBtn = document.getElementById('subtab-btn-flights');

                if (mapSubBtn) mapSubBtn.classList.toggle('hidden', !canEditSquadron);
                if (orgSubBtn) orgSubBtn.classList.toggle('hidden', !canEditSquadron);
                if (flightsSubBtn) flightsSubBtn.classList.toggle('hidden', !canEditFlights);
                if (sqnTabBtn) {
                    sqnTabBtn.classList.toggle('hidden', !(canEditSquadron || canEditFlights));
                }
                if (canEditSquadron) {
                    initMapLocationsAdmin();
                    initOrgChartsAdmin();
                }
                if (canEditFlights) {
                    initFlightsAdmin();
                }

                if (currentUserPermissions.includes('manage_users')) {
                    document.getElementById('tab-btn-users').classList.remove('hidden');
                    loadUsers();
                } else {
                    document.getElementById('tab-btn-users').classList.add('hidden');
                }

                if (currentUserPermissions.includes('manage_roles')) {
                    document.getElementById('subtab-btn-roles').classList.remove('hidden');
                    if (typeof loadRolesMatrix === 'function') loadRolesMatrix();
                } else {
                    const rolesTab = document.getElementById('subtab-btn-roles');
                    if (rolesTab) rolesTab.classList.add('hidden');
                }

                const deviceKioskCard = document.getElementById('device-kiosk-settings-card');
                if (deviceKioskCard) {
                    if (currentUserPermissions.includes('set_kiosk')) {
                        deviceKioskCard.classList.remove('hidden');
                        renderDeviceKioskSettings();
                    } else {
                        deviceKioskCard.classList.add('hidden');
                    }
                }

                window.dispatchEvent(new CustomEvent('admin:authenticated'));
                if (window.checkUrlTab) window.checkUrlTab();

                const activeBtn = document.querySelector('.tab-btn.active');
                if (!activeBtn || activeBtn.classList.contains('hidden')) {
                    const firstVisible = document.querySelector('.tab-btn:not(.hidden)');
                    if (firstVisible) {
                        switchTab(firstVisible.getAttribute('data-target'), false);
                    }
                }
            } else {
                currentUserPermissions = [];
                document.getElementById('device-kiosk-settings-card')?.classList.add('hidden');
                loginSection.classList.remove('hidden');
                adminSection.classList.add('hidden');
                if (headerTitle) headerTitle.textContent = 'Login';
                document.getElementById('username').focus();
            }
        } catch (e) {
            console.error('Auth error', e);
        }
    }

    // Login
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;
        
        try {
            await apiFetch('api/auth.php?action=login', 'POST', {username, password});
            checkAuth();
        } catch (err) {
            // Toast will handle the error display automatically via apiFetch
        }
    });

    // Logout
    btnLogout?.addEventListener('click', async () => {
        await apiFetch('api/auth.php?action=logout', 'POST');
        checkAuth();
    });

    // Load Slide Sets
    async function loadSets() {
        try {
            const data = await apiFetch('api/slides.php?action=list_sets');
            
            setsList.innerHTML = '';
            if (data && data.sets) {
                data.sets.forEach(set => {
                    // Add to list
                    const div = document.createElement('div');
                    div.className = 'set-item';
                    div.innerHTML = `
                        <span><span class="material-symbols-outlined list-icon">${sanitizeEscapeHtml(set.icon || 'folder')}</span><strong>${sanitizeEscapeHtml(set.name)}</strong> ${set.is_active ? '(ACTIVE)' : ''}</span>
                        <button class="btn" data-action="setActive" data-id="${sanitizeEscapeHtml(set.id)}" title="Set Active"><span class="material-symbols-outlined">check_circle</span></button>
                    `;
                    setsList.appendChild(div);
                });
            }
        } catch (e) {
            console.error('Failed to load sets', e);
        }
    }

    const setActiveSet = async (id) => {
        await apiFetch('api/slides.php?action=set_active', 'POST', {set_id: id});
        loadSets();
    };

    // Delegate events for sets list
    document.getElementById('sets-list').addEventListener('click', (e) => {
        const target = e.target.closest('[data-action]');
        if (target) {
            const action = target.getAttribute('data-action');
            if (action === 'setActive') {
                setActiveSet(target.getAttribute('data-id'));
            }
        }
    });

    // Handle icon picker popover selection
    document.querySelectorAll('.icon-radio').forEach(radio => {
        radio.addEventListener('change', (e) => {
            document.getElementById('selected-icon-display').textContent = e.target.value;
            const popover = document.getElementById('icon-picker');
            if (popover.hidePopover) popover.hidePopover();
        });
    });

    // Create Set
    createSetForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('new-set-name').value;
        const icon = document.querySelector('input[name="new-set-icon"]:checked').value;
        
        await apiFetch('api/slides.php?action=create_set', 'POST', {name, icon});
        document.getElementById('new-set-name').value = '';
        // Reset icon
        document.getElementById('icon-folder').checked = true;
        document.getElementById('selected-icon-display').textContent = 'folder';
        
        loadSets();
    });



    // --- Subtabs Logic ---
    const subTabBtns = document.querySelectorAll('.sub-tab-btn');
    const subTabContents = document.querySelectorAll('.sub-tab-content');

    function switchSubTab(targetId) {
        subTabContents.forEach(c => c.classList.add('hidden'));
        subTabBtns.forEach(b => b.classList.remove('active'));
        const targetEl = document.getElementById(targetId);
        if (targetEl) targetEl.classList.remove('hidden');
        const btnEl = document.querySelector(`.sub-tab-btn[data-subtarget="${targetId}"]`);
        if (btnEl) btnEl.classList.add('active');

        // Update URL
        const url = new URL(window.location);
        url.searchParams.set('subtab', targetId.replace('subtab-', ''));
        window.history.replaceState({}, '', url);

        if (targetId === 'subtab-map-locations' && currentUserPermissions.includes('edit_squadron_info')) {
            refreshMapLocationsAdmin();
        } else if (targetId === 'subtab-org-charts' && currentUserPermissions.includes('edit_squadron_info')) {
            refreshOrgChartsAdmin();
        } else if (targetId === 'subtab-flights' && currentUserPermissions.includes('edit_flights')) {
            refreshFlightsAdmin();
        }
    }

    subTabBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            switchSubTab(btn.getAttribute('data-subtarget'));
        });
    });

    // Load initial subtab from URL
    const urlParamsSub = new URLSearchParams(window.location.search);
    if (urlParamsSub.has('subtab')) {
        const target = `subtab-${urlParamsSub.get('subtab')}`;
        if (document.getElementById(target)) switchSubTab(target);
    }

    // --- Tabs Logic ---
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');
    
    function switchTab(targetId, updateUrl = true) {
        // Remove active from all
        tabBtns.forEach(b => b.classList.remove('active'));
        tabContents.forEach(c => c.classList.add('hidden'));
        
        // Add active to clicked
        const btn = document.querySelector(`.tab-btn[data-target="${targetId}"]`);
        if (btn) btn.classList.add('active');
        const content = document.getElementById(targetId);
        if (content) {
            content.classList.remove('hidden');
            
            // Check if this tab has sub-tabs
            const subTabs = Array.from(content.querySelectorAll('.sub-tab-btn:not(.hidden)'));
            if (subTabs.length > 0) {
                const activeSubtab = content.querySelector('.sub-tab-btn.active:not(.hidden)');
                if (activeSubtab) {
                    switchSubTab(activeSubtab.getAttribute('data-subtarget'));
                } else {
                    // Default to first visible sub-tab
                    switchSubTab(subTabs[0].getAttribute('data-subtarget'));
                }
            }
        }
        
        if (updateUrl) {
            const url = new URL(window.location);
            url.searchParams.set('tab', targetId);
            window.history.replaceState({}, '', url);
        }
        
        // If Images tab clicked, load images
        if (targetId === 'tab-images') {
            loadTags();
            loadAdminGallery(1);
        } else if (targetId === 'tab-awards' && currentUserPermissions.includes('edit_awards')) {
            loadAdminAwards();
        }
    }
    
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            switchTab(btn.getAttribute('data-target'));
        });
    });
    
    // Read tab from URL on load (we'll do this after checking auth)
    window.checkUrlTab = () => {
        const urlParams = new URLSearchParams(window.location.search);
        const tab = urlParams.get('tab');
        if (tab && document.getElementById(tab)) {
            switchTab(tab, false);
        }
    };

    // --- Reorder Slide Sets ---
    const reorderSetsModal = document.getElementById('reorder-sets-modal');
    const reorderSetsList = document.getElementById('reorder-sets-list');
    let reorderSetsIds = [];

    document.getElementById('btn-reorder-sets').addEventListener('click', async () => {
        try {
            const data = await apiFetch('api/slides.php?action=list_sets');
            
            if (data && data.sets) {
                let sets = data.sets.sort((a,b) => a.display_order - b.display_order);
                
                reorderSetsIds = sets.map(s => s.id);
                reorderSetsList.innerHTML = sets.map(s => `
                    <div class="reorder-item reorder-list-item" draggable="true" data-id="${sanitizeEscapeHtml(s.id)}">
                        <span class="material-symbols-outlined drag-handle">drag_indicator</span>
                        <span class="material-symbols-outlined list-icon">${sanitizeEscapeHtml(s.icon || 'folder')}</span>
                        ${sanitizeEscapeHtml(s.name)} ${s.is_active ? '(ACTIVE)' : ''}
                    </div>
                `).join('');
                
                setupDragAndDrop(reorderSetsList, (newOrder) => {
                    reorderSetsIds = newOrder;
                });
                
                reorderSetsModal.classList.remove('hidden');
            }
        } catch (e) {
            console.error('Failed to load sets for reorder', e);
        }
    });

    document.getElementById('btn-close-reorder-sets').addEventListener('click', () => {
        reorderSetsModal.classList.add('hidden');
    });

    document.getElementById('btn-save-reorder-sets').addEventListener('click', async () => {
        try {
            await apiFetch('api/slides.php?action=reorder_sets', 'POST', { ordered_ids: reorderSetsIds });
            reorderSetsModal.classList.add('hidden');
            Toast.show('Slide set order saved', 'success');
            loadSets();
        } catch (e) {
            console.error('Failed to reorder sets', e);
        }
    });

    // --- Admin Image Gallery ---
    const adminGalleryGrid = document.getElementById('admin-gallery-grid');
    const btnRegenThumbs = document.getElementById('btn-regen-thumbs');
    
    // Use the reusable Pagination component
    const adminPagination = new Pagination('admin-gallery-pagination', (page) => {
        loadAdminGallery(page);
    });

    let currentAdminTagFilter = [];

    async function loadAdminGallery(page) {
        const searchInput = document.getElementById('admin-gallery-search').value;
        const tagFilter = currentAdminTagFilter.join(',');
        
        const params = new URLSearchParams({
            action: 'list',
            page: page,
            limit: 18,
            search: searchInput,
            tag: tagFilter
        });
        
        try {
            const data = await apiFetch(`api/images.php?${params.toString()}`);
            if (!data || !data.images) return;
            
            // Store globally to use when editing
            window.currentAdminImages = data.images;
            
            adminGalleryGrid.innerHTML = data.images.map(img => `
                <div class="admin-gallery-item-container">
                    <img src="${sanitizeEscapeHtml(sanitizeUrl(img.thumb_url))}" class="admin-gallery-item" title="${sanitizeEscapeHtml(img.filename)}">
                    <button class="admin-edit-overlay-btn" data-action="openMetadata" data-id="${sanitizeEscapeHtml(img.id)}" title="Edit Metadata">
                        <span class="material-symbols-outlined">edit</span>
                    </button>
                    <button class="admin-delete-overlay" data-action="deleteImage" data-filename="${sanitizeEscapeHtml(img.filename)}" title="Delete Image">
                        <span class="material-symbols-outlined">delete</span>
                    </button>
                    ${img.tags && img.tags.length > 0 ? `<div class="admin-img-tags">${sanitizeEscapeHtml([...img.tags].sort().join(', '))}</div>` : ''}
                </div>
            `).join('');
            
            adminPagination.render(data.page, data.pages);
        } catch (e) {
            console.error('Failed to load admin gallery', e);
        }
    }
    
    document.getElementById('btn-admin-gallery-search').addEventListener('click', () => loadAdminGallery(1));
    document.getElementById('admin-gallery-search').addEventListener('keyup', (e) => {
        if(e.key === 'Enter') loadAdminGallery(1);
    });
    
    // --- Image Metadata Modal ---
    const metadataModal = document.getElementById('image-metadata-modal');
    const metadataForm = document.getElementById('metadata-form');
    let currentTags = [];
    let allAvailableTags = [];
    
    async function loadTags() {
        try {
            const data = await apiFetch('api/images.php?action=get_tags');
            if (data && data.tags) {
                allAvailableTags = data.tags;
                renderAdminTagFilter();
            }
        } catch (e) {
            console.error('Failed to load tags', e);
        }
    }
    
    function renderAdminTagFilter() {
        const filterContainer = document.getElementById('admin-gallery-tag-filter');
        if (!filterContainer) return;
        filterContainer.innerHTML = `
            <div class="filter-tag ${currentAdminTagFilter.length === 0 ? 'active' : ''}" data-action="setTagFilter" data-tag="">All Tags</div>
            ${allAvailableTags.map(t => `<div class="filter-tag ${currentAdminTagFilter.includes(t) ? 'active' : ''}" data-action="setTagFilter" data-tag="${sanitizeEscapeHtml(t)}">${sanitizeEscapeHtml(t)}</div>`).join('')}
        `;
    }
    
    const setAdminTagFilter = (tag) => {
        if (tag === '') {
            currentAdminTagFilter = [];
        } else {
            const index = currentAdminTagFilter.indexOf(tag);
            if (index > -1) {
                currentAdminTagFilter.splice(index, 1);
            } else {
                currentAdminTagFilter.push(tag);
            }
        }
        renderAdminTagFilter();
        loadAdminGallery(1);
    };
    
    // Delegate events for tag filter
    document.getElementById('admin-gallery-tag-filter')?.addEventListener('click', (e) => {
        const target = e.target.closest('[data-action]');
        if (target && target.getAttribute('data-action') === 'setTagFilter') {
            setAdminTagFilter(target.getAttribute('data-tag'));
        }
    });

    const openMetadataModal = (id) => {
        const img = window.currentAdminImages.find(i => i.id == id);
        if(!img) return;
        
        if (window.ImageEditor) {
            window.ImageEditor.edit(img, {
                onAccept: () => {
                    loadAdminGallery(adminPagination.currentPage);
                    loadTags();
                }
            });
        }
    };
    
    // Delegate events for gallery
    document.getElementById('admin-gallery-grid')?.addEventListener('click', (e) => {
        const target = e.target.closest('[data-action]');
        if (target) {
            const action = target.getAttribute('data-action');
            if (action === 'openMetadata') {
                openMetadataModal(target.getAttribute('data-id'));
            } else if (action === 'deleteImage') {
                deleteAdminImage(target.getAttribute('data-filename'));
            }
        }
    });
    
    const deleteAdminImage = async (filename) => {
        if (!confirm(`Are you sure you want to permanently delete ${filename}?`)) return;
        
        try {
            await apiFetch('api/images.php?action=delete', 'POST', { filename });
            Toast.show('Image deleted', 'success');
            loadAdminGallery(adminPagination.currentPage);
        } catch (e) {
            console.error('Failed to delete image', e);
        }
    };
    
    btnRegenThumbs.addEventListener('click', async () => {
        const originalText = btnRegenThumbs.innerHTML;
        btnRegenThumbs.innerHTML = '<span class="material-symbols-outlined loading-spinner">autorenew</span> Working...';
        btnRegenThumbs.disabled = true;
        
        try {
            const data = await apiFetch('api/images.php?action=regenerate_all');
            
            const gdLoaded = data.gd_loaded !== undefined ? data.gd_loaded : (data.debug ? data.debug.gd_loaded : true);
            if (!gdLoaded) {
                Toast.show('Warning: The PHP GD library is STILL NOT loaded by the web server. Please ensure you edited the correct php.ini and fully restarted Apache in XAMPP.', 'error');
            } else {
                Toast.show(`Successfully generated ${data.count} new thumbnails!`, 'success');
            }
            loadAdminGallery(adminPagination.currentPage); // refresh grid to show new thumbs
        } catch (e) {
            console.error('Error during regeneration', e);
        }
        
        btnRegenThumbs.innerHTML = originalText;
        btnRegenThumbs.disabled = false;
    });

    // --- Upload Modal Logic ---
    const btnOpenUploadModal = document.getElementById('btn-open-upload-modal'); // slide form
    const btnOpenGalleryUploadModal = document.getElementById('btn-open-gallery-upload-modal'); // gallery
    
    function openUploadModal() {
        if (window.ImageEditor) {
            window.ImageEditor.openNew({
                onAccept: () => {
                    loadAdminGallery(1);
                    loadTags();
                }
            });
        }
    }

    if (btnOpenUploadModal) btnOpenUploadModal.addEventListener('click', openUploadModal);
    if (btnOpenGalleryUploadModal) btnOpenGalleryUploadModal.addEventListener('click', openUploadModal);

    // --- Settings Tab Logic ---
    async function loadGlobalSettings() {
        try {
            const data = await apiFetch('api/settings.php?action=global_config');
            if (data) {
                document.getElementById('global-sidebar-text').value = data.sidebarText || '';
                document.getElementById('global-slide-speed').value = data.slideSpeed || 10;
            }
        } catch (e) {
            console.error('Failed to load global settings', e);
        }
    }

    document.getElementById('btn-save-global-settings')?.addEventListener('click', async () => {
        const btn = document.getElementById('btn-save-global-settings');
        const originalText = btn.innerHTML;
        btn.innerHTML = '<span class="material-symbols-outlined loading-spinner">autorenew</span> Saving...';
        btn.disabled = true;

        const payload = {
            sidebarText: document.getElementById('global-sidebar-text').value,
            slideSpeed: parseInt(document.getElementById('global-slide-speed').value, 10) || 10
        };

        try {
            await apiFetch('api/settings.php?action=global_config', 'POST', payload);
            btn.innerHTML = '<span class="material-symbols-outlined mr-sm">check</span> Saved!';
            btn.style.background = 'rgba(0, 200, 100, 0.6)';
            setTimeout(() => {
                btn.innerHTML = originalText;
                btn.style.background = '';
                btn.disabled = false;
            }, ADMIN_CONFIG.BUTTON_RESET_TIMEOUT_MS);
        } catch (e) {
            btn.innerHTML = 'Error saving';
            setTimeout(() => {
                btn.innerHTML = originalText;
                btn.disabled = false;
            }, ADMIN_CONFIG.BUTTON_RESET_TIMEOUT_MS);
        }
    });

    // --- Device Kiosk Mode Settings ---
    function renderDeviceKioskSettings() {
        const badge = document.getElementById('device-kiosk-status-badge');
        const toggleBtn = document.getElementById('btn-toggle-device-kiosk');
        if (!badge || !toggleBtn) return;

        const active = isLocalStorageKioskEnabled();
        badge.textContent = active ? 'Active' : 'Inactive';
        badge.dataset.active = String(active);

        if (active) {
            toggleBtn.className = 'btn btn-danger mt-xs';
            toggleBtn.innerHTML = '<span class="material-symbols-outlined">tv_off</span> Disable Kiosk Mode on This Device';
        } else {
            toggleBtn.className = 'btn btn-primary mt-xs';
            toggleBtn.innerHTML = '<span class="material-symbols-outlined">tv</span> Enable Kiosk Mode on This Device';
        }
    }

    document.getElementById('btn-toggle-device-kiosk')?.addEventListener('click', async () => {
        if (!currentUserPermissions.includes('set_kiosk')) {
            Toast.show('You do not have permission to set kiosk mode.', 'error');
            return;
        }

        const currentlyEnabled = isLocalStorageKioskEnabled();
        if (currentlyEnabled) {
            setLocalStorageKiosk(false);
            renderDeviceKioskSettings();
            Toast.show('Kiosk mode disabled on this device.', 'success');
            return;
        }

        const saved = setLocalStorageKiosk(true);
        if (!saved) {
            Toast.show('Could not access device storage to enable kiosk mode.', 'error');
            return;
        }

        try {
            await apiFetch('api/auth.php?action=logout', 'POST');
        } catch (_) {
            // Continue launching kiosk display board even if logout fails
        }
        window.location.href = 'index.php?page=displayboard&kiosk=1';
    });

    // --- Menu Order Logic ---
    let currentMenuOrder = [];
    let currentDefaultPage = 'displayboard';
    
    async function loadMenuOrderSettings() {
        try {
            const result = await apiFetch('api/settings.php?action=menu_order');
            currentMenuOrder = result.menu_order || ['home.php', 'programme.php', 'index.php', 'documents.php'];
            currentDefaultPage = result.default_page || 'displayboard';
            renderMenuOrderManager();
        } catch (e) {
            console.error('Failed to load menu order settings', e);
        }
    }

    function renderMenuOrderManager() {
        const container = document.getElementById('menu-order-manager-container');
        if (!container) return;
        
        renderList('menu-order-manager-container', currentMenuOrder, {
            hideRemove: true,
            renderInner: (page) => {
                const pageNames = {
                    'home.php': 'Home',
                    'programme.php': 'Programme',
                    'index.php': 'Display Board',
                    'documents.php': 'Documents',
                    'profile.php': 'Profile'
                };
                const routePages = {
                    'home.php': 'home',
                    'programme.php': 'programme',
                    'index.php': 'displayboard',
                    'documents.php': 'documents',
                    'profile.php': 'profile'
                };
                const routePage = routePages[page] || page;
                const isDefault = (routePage === currentDefaultPage);
                
                return `<span class="font-bold flex-1">${pageNames[page] || page}</span>
                        <label class="cursor-pointer text-sm transition-colors mr-sm" style="border-radius: 4px; padding: 4px 10px; display: inline-block; background: ${isDefault ? 'var(--color-secondary)' : 'transparent'}; color: ${isDefault ? 'white' : 'inherit'}; border: 1px solid ${isDefault ? 'var(--color-secondary)' : '#ccc'};">
                            <input type="radio" name="default_page_radio" value="${routePage}" ${isDefault ? 'checked' : ''} class="hidden">
                            Initial Page
                        </label>`;
            },
            bindEvents: (el, page, idx) => {
                const radioInput = el.querySelector('input[type="radio"]');
                if (radioInput) {
                    radioInput.addEventListener('change', (e) => {
                        if (e.target.checked) {
                            currentDefaultPage = e.target.value;
                            renderMenuOrderManager();
                        }
                    });
                }
            },
            onReorder: (newArr) => {
                currentMenuOrder = newArr;
                renderMenuOrderManager();
            }
        });
    }

    document.getElementById('btn-save-menu-order')?.addEventListener('click', async () => {
        const btn = document.getElementById('btn-save-menu-order');
        const originalText = btn.innerHTML;
        btn.innerHTML = '<span class="material-symbols-outlined loading-spinner">autorenew</span> Saving...';
        btn.disabled = true;

        try {
            await apiFetch('api/settings.php?action=menu_order', 'POST', {
                menu_order: currentMenuOrder,
                default_page: currentDefaultPage
            });
            btn.innerHTML = '<span class="material-symbols-outlined mr-sm">check</span> Saved!';
            btn.style.background = 'rgba(0, 200, 100, 0.6)';
            setTimeout(() => {
                btn.innerHTML = originalText;
                btn.style.background = '';
                btn.disabled = false;
            }, ADMIN_CONFIG.BUTTON_RESET_TIMEOUT_MS);
        } catch (e) {
            btn.innerHTML = 'Error saving';
            setTimeout(() => {
                btn.innerHTML = originalText;
                btn.disabled = false;
            }, ADMIN_CONFIG.BUTTON_RESET_TIMEOUT_MS);
        }
    });

    loadGlobalSettings();
    loadMenuOrderSettings();

    // User Management
    let rolesData = [];

    async function loadUsers() {
        const data = await apiFetch('api/users.php?action=list');
        if (data && data.users) {
            rolesData = data.roles || [];
            const tbody = document.getElementById('users-table-body');
            tbody.innerHTML = '';

            data.users.forEach(user => {
                const tr = document.createElement('tr');
                tr.style.borderBottom = '1px solid var(--color-border)';

                // Status select
                const statusOptions = ['pending', 'active', 'disabled'].map(s =>
                    `<option value="${s}" ${user.status === s ? 'selected' : ''}>${s.charAt(0).toUpperCase() + s.slice(1)}</option>`
                ).join('');

                // Role select
                const roleOptions = `<option value="">(No Role)</option>` + rolesData.map(r =>
                    `<option value="${sanitizeEscapeHtml(r.id)}" ${user.role_id == r.id ? 'selected' : ''}>${sanitizeEscapeHtml(r.name)}</option>`
                ).join('');

                tr.innerHTML = `
                    <td class="p-sm">${sanitizeEscapeHtml(user.id)}</td>
                    <td class="p-sm"><strong>${sanitizeEscapeHtml(user.username)}</strong></td>
                    <td class="p-sm">${sanitizeEscapeHtml(user.display_name || '')}</td>
                    <td class="p-sm">
                        <select class="form-control admin-select-status w-auto" data-id="${sanitizeEscapeHtml(user.id)}">
                            ${statusOptions}
                        </select>
                    </td>
                    <td class="p-sm">
                        <select class="form-control admin-select-role w-auto" data-id="${sanitizeEscapeHtml(user.id)}">
                            ${roleOptions}
                        </select>
                    </td>
                    <td class="p-sm">
                        <div class="flex-row gap-xs">
                            <button class="btn btn-secondary btn-change-user-pwd" data-id="${sanitizeEscapeHtml(user.id)}" data-username="${sanitizeEscapeHtml(user.username)}" title="Change Password">
                                <span class="material-symbols-outlined">key</span>
                            </button>
                            <button class="btn btn-primary btn-delete-user" data-id="${sanitizeEscapeHtml(user.id)}" title="Delete User">
                                <span class="material-symbols-outlined">delete</span>
                            </button>
                        </div>
                    </td>
                `;
                tbody.appendChild(tr);
            });

            // Add event listeners
            document.querySelectorAll('.admin-select-status').forEach(sel => {
                sel.addEventListener('change', async (e) => {
                    const id = e.target.getAttribute('data-id');
                    const status = e.target.value;
                    try {
                        await apiFetch('api/users.php?action=update_status', 'POST', { user_id: id, status: status });
                        Toast.show('Status updated', 'success');
                    } catch (err) {
                        Toast.show('Failed to update status', 'error');
                        loadUsers(); // revert UI
                    }
                });
            });

            document.querySelectorAll('.admin-select-role').forEach(sel => {
                sel.addEventListener('change', async (e) => {
                    const id = e.target.getAttribute('data-id');
                    const roleId = e.target.value;
                    try {
                        await apiFetch('api/users.php?action=update_role', 'POST', { user_id: id, role_id: roleId });
                        Toast.show('Role updated', 'success');
                    } catch (err) {
                        Toast.show('Failed to update role', 'error');
                        loadUsers(); // revert UI
                    }
                });
            });

            document.querySelectorAll('.btn-change-user-pwd').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    const id = e.currentTarget.getAttribute('data-id');
                    const username = e.currentTarget.getAttribute('data-username');
                    document.getElementById('change-password-user-id').value = id;
                    document.getElementById('change-password-username-display').textContent = `User: ${username}`;
                    document.getElementById('admin-new-password').value = '';
                    document.getElementById('admin-confirm-password').value = '';
                    document.getElementById('admin-change-password-modal').classList.remove('hidden');
                });
            });

            document.querySelectorAll('.btn-delete-user').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    if (confirm('Are you sure you want to delete this user?')) {
                        const id = e.currentTarget.getAttribute('data-id');
                        try {
                            await apiFetch('api/users.php?action=delete_user', 'POST', { user_id: id });
                            Toast.show('User deleted', 'success');
                            loadUsers();
                        } catch (err) {
                            Toast.show('Failed to delete user', 'error');
                        }
                    }
                });
            });
        }
    }

    // --- Roles Management ---
    const btnSaveRoles = document.getElementById('btn-save-roles');
    const roleDeleteDialog = createRoleDeleteDialog({
        dialogEl: document.getElementById('role-delete-dialog')
    });

    async function refreshUserRolesIfPermitted() {
        if (currentUserPermissions.includes('manage_users')) {
            await loadUsers();
        }
    }

    async function loadRolesMatrix() {
        if (!currentUserPermissions.includes('manage_roles')) return;
        const rolesTab = document.getElementById('subtab-btn-roles');
        if (rolesTab) rolesTab.style.display = 'inline-block';

        try {
            const data = await apiFetch('api/roles.php?action=list');
            if (data.roles && data.permissions) {
                rolesData = data.roles;
                const thead = document.getElementById('roles-table-head');
                const tbody = document.getElementById('roles-table-body');

                renderRolesMatrixTable({
                    thead,
                    tbody,
                    roles: data.roles,
                    permissions: data.permissions,
                    rolePermissions: data.role_permissions || {},
                    onCreateRole: async ({ name, permission_ids }) => {
                        try {
                            await apiFetch('api/roles.php?action=create', 'POST', { name, permission_ids });
                            Toast.show(`Role "${name}" added`, 'success');
                            await loadRolesMatrix();
                            await refreshUserRolesIfPermitted();
                        } catch (err) {
                            console.error('Failed to create role', err);
                        }
                    },
                    onRenameRole: async (role, newName) => {
                        try {
                            await apiFetch('api/roles.php?action=rename', 'POST', {
                                role_id: role.id,
                                name: newName
                            });
                            Toast.show(`Renamed role to "${newName}"`, 'success');
                            await loadRolesMatrix();
                            await refreshUserRolesIfPermitted();
                        } catch (err) {
                            console.error('Failed to rename role', err);
                            await loadRolesMatrix();
                        }
                    },
                    onDeleteRole: async (role) => {
                        const confirmed = await roleDeleteDialog.confirmDeleteRole(role);
                        if (!confirmed) return;

                        try {
                            await apiFetch('api/roles.php?action=delete', 'POST', { role_id: role.id });
                            Toast.show(`Role "${role.name}" deleted`, 'success');
                            await loadRolesMatrix();
                            await refreshUserRolesIfPermitted();
                        } catch (err) {
                            console.error('Failed to delete role', err);
                        }
                    }
                });
            }
        } catch (e) {
            console.error("Error loading roles", e);
        }
    }

    if (btnSaveRoles) {
        btnSaveRoles.addEventListener('click', async () => {
            const originalText = btnSaveRoles.innerHTML;
            btnSaveRoles.innerHTML = '<span class="material-symbols-outlined loading-spinner">autorenew</span> Saving...';
            btnSaveRoles.disabled = true;

            try {
                const rolesMap = {};
                document.querySelectorAll('.role-perm-checkbox').forEach(cb => {
                    const rId = cb.getAttribute('data-role-id');
                    const pId = parseInt(cb.getAttribute('data-perm-id'));
                    if (!rolesMap[rId]) rolesMap[rId] = [];
                    if (cb.checked || cb.disabled) { 
                        rolesMap[rId].push(pId);
                    }
                });

                for (const [rId, pIds] of Object.entries(rolesMap)) {
                    await apiFetch('api/roles.php?action=update', 'POST', { role_id: rId, permission_ids: [...new Set(pIds)] });
                }
                
                Toast.show('Roles updated successfully', 'success');
            } catch(e) {
                Toast.show('Failed to update roles', 'error');
            }
            
            btnSaveRoles.innerHTML = originalText;
            btnSaveRoles.disabled = false;
        });
    }

    // Add User Modal
    const btnAddUser = document.getElementById('btn-add-user');
    const addUserModal = document.getElementById('add-user-modal');
    const btnCloseAddUser = document.getElementById('btn-close-add-user');
    const addUserForm = document.getElementById('add-user-form');
    const addUserRoleSelect = document.getElementById('add-user-role');

    if (btnAddUser) {
        btnAddUser.addEventListener('click', () => {
            addUserRoleSelect.innerHTML = `<option value="">(No Role)</option>` + rolesData.map(r => 
                `<option value="${sanitizeEscapeHtml(r.id)}">${sanitizeEscapeHtml(r.name)}</option>`
            ).join('');
            document.getElementById('add-user-username').value = '';
            document.getElementById('add-user-display').value = '';
            document.getElementById('add-user-password').value = '';
            addUserModal.classList.remove('hidden');
        });
    }

    if (btnCloseAddUser) {
        btnCloseAddUser.addEventListener('click', () => {
            addUserModal.classList.add('hidden');
        });
    }

    if (addUserForm) {
        addUserForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const username = document.getElementById('add-user-username').value;
            const display_name = document.getElementById('add-user-display').value;
            const password = document.getElementById('add-user-password').value;
            const role_id = addUserRoleSelect.value;
            
            try {
                const result = await apiFetch('api/users.php?action=add_user', 'POST', {
                    username, display_name, password, role_id
                });
                if (result.success) {
                    Toast.show('User added successfully', 'success');
                    addUserModal.classList.add('hidden');
                    loadUsers();
                } else {
                    Toast.show(result.error || 'Failed to add user', 'error');
                }
            } catch (err) {
                Toast.show('An error occurred', 'error');
            }
        });
    }

    // Admin Change User Password Modal
    const adminChangePasswordModal = document.getElementById('admin-change-password-modal');
    const btnCloseAdminChangePassword = document.getElementById('btn-close-admin-change-password');
    const adminChangePasswordForm = document.getElementById('admin-change-password-form');

    if (btnCloseAdminChangePassword) {
        btnCloseAdminChangePassword.addEventListener('click', () => {
            adminChangePasswordModal.classList.add('hidden');
        });
    }

    if (adminChangePasswordForm) {
        adminChangePasswordForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const user_id = document.getElementById('change-password-user-id').value;
            const new_password = document.getElementById('admin-new-password').value;
            const confirm_password = document.getElementById('admin-confirm-password').value;

            if (new_password !== confirm_password) {
                Toast.show('Passwords do not match', 'error');
                return;
            }

            try {
                const result = await apiFetch('api/users.php?action=change_user_password', 'POST', {
                    user_id, new_password
                });
                if (result.success) {
                    Toast.show('Password updated successfully', 'success');
                    adminChangePasswordModal.classList.add('hidden');
                } else {
                    Toast.show(result.error || 'Failed to update password', 'error');
                }
            } catch (err) {
                Toast.show('An error occurred', 'error');
            }
        });
    }

    // expose loadUsers and loadRolesMatrix for the checkAuth scope workaround if needed
    window.loadUsers = loadUsers;
    window.loadRolesMatrix = loadRolesMatrix;

    // --- Cadet Awards Admin Tab ---
    let awardsAdminInitialized = false;
    let allStoredAwards = [];
    let pendingImportRecords = [];
    let awardsCurrentPage = 1;
    const AWARDS_PAGE_SIZE = 20;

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

        if (catSelect && filterCat) {
            const catOptions = AWARD_CATEGORIES.map((c) => `<option value="${sanitizeEscapeHtml(c.name)}">${sanitizeEscapeHtml(c.name)}</option>`).join('');
            catSelect.innerHTML = `${catOptions}<option value="Special">Special / Other</option>`;
            filterCat.innerHTML = `<option value="all">All Categories</option>${catOptions}<option value="Special">Special / Other</option>`;
            populateManualAwardLevels();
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
                    .map((l) => `<option value="${sanitizeEscapeHtml(l.label)}">${sanitizeEscapeHtml(l.shortLabel || l.label)}</option>`)
                    .join('');
            } else {
                levelSelect.classList.add('hidden');
                customLevelInput.classList.remove('hidden');
                customLevelInput.required = true;
            }
        }

        catSelect?.addEventListener('change', populateManualAwardLevels);

        // Dropzone & CSV parsing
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
                if (confirmImportBtn) {
                    confirmImportBtn.disabled = !canSubmit;
                }
                if (!canSubmit) {
                    Toast.show('No active cadet award rows found in this CSV.', 'warning');
                }

                const formatLabel = combined.stats.format === 'combined'
                    ? 'Combined: PTS List + Matrix'
                    : (combined.stats.format === 'matrix' ? 'Cadet Matrix (smart sync)' : 'PTS Awards List (exact dates)');

                if (assumeDateWrap && assumeDateCheckbox) {
                    if ((combined.stats.undatedCount || 0) > 0) {
                        assumeDateWrap.classList.remove('hidden');
                        // Default unchecked for initial baseline import; auto-check on subsequent updates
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
                                <td><strong>${sanitizeEscapeHtml(rec.rank)} ${sanitizeEscapeHtml(rec.display_name)}</strong></td>
                                <td>${sanitizeEscapeHtml(rec.category)}</td>
                                <td class="flex-row align-center gap-xs">
                                    ${badge.badgeUrl ? `<img src="${sanitizeEscapeHtml(badge.badgeUrl)}" alt="" class="admin-badge-thumb">` : ''}
                                    <span>${sanitizeEscapeHtml(rec.level)}</span>
                                </td>
                                <td>${sanitizeEscapeHtml(rec.awarded_date || '—')}</td>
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

        // Manual award creation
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

        // Filter listeners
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

        // Clear Dashy data dialog with light-dismiss fallback
        const clearDialog = document.getElementById('awards-clear-dialog');
        if (clearDialog && typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
            const isOutside = (ev) => {
                const r = clearDialog.getBoundingClientRect();
                return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
            };
            let pressedOutside = false;
            clearDialog.addEventListener('pointerdown', (ev) => { pressedOutside = isOutside(ev); });
            clearDialog.addEventListener('pointerup', (ev) => {
                if (pressedOutside && isOutside(ev)) clearDialog.close('');
                pressedOutside = false;
            });
        }

        document.getElementById('btn-clear-dashy-awards')?.addEventListener('click', () => {
            if (clearDialog && typeof clearDialog.showModal === 'function') {
                clearDialog.showModal();
            }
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

        // Row delete delegation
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

    const awardsPagination = document.getElementById('awards-admin-pagination')
        ? new Pagination('awards-admin-pagination', (page) => {
            awardsCurrentPage = page;
            renderAdminAwardsTable();
        })
        : null;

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
                        <td>${badge.badgeUrl ? `<img src="${sanitizeEscapeHtml(badge.badgeUrl)}" alt="" class="admin-badge-thumb">` : '<span class="material-symbols-outlined">military_tech</span>'}</td>
                        <td><strong>${sanitizeEscapeHtml(a.rank)} ${sanitizeEscapeHtml(a.display_name)}</strong></td>
                        <td>${sanitizeEscapeHtml(a.category)}</td>
                        <td>${sanitizeEscapeHtml(a.level)}</td>
                        <td>${sanitizeEscapeHtml(a.awarded_date || '—')}</td>
                        <td><span class="${srcClass}">${sanitizeEscapeHtml(a.source)}</span></td>
                        <td class="center">
                            <button type="button" class="btn btn-remove" data-action="deleteAward" data-id="${sanitizeEscapeHtml(a.id)}" title="Delete Award" aria-label="Delete Award">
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

    checkAuth();
});

// Add spin animation to document for the autorenew icon
const style = document.createElement('style');
style.textContent = `
    @keyframes spin { 100% { transform: rotate(360deg); } }
`;
document.head.appendChild(style);




// js/programme_admin.js
document.addEventListener('DOMContentLoaded', () => {
    let progConfig = { uniforms: [], activity_types: [], classifications: [], parade_nights: [], ranks: [], staff: [] };

    const btnSave = document.getElementById('btn-save-programme');
    const renameDialog = createProgrammeRenameDialog({
        dialogEl: document.getElementById('programme-rename-dialog'),
        apiFetchFn: apiFetch
    });

    /**
     * Persists the current programme configuration to the backend.
     */
    async function saveConfig() {
        await apiFetch('api/programme.php?action=config', 'POST', progConfig);
    }

    /**
     * Formats and displays a success Toast after saving a rename/promotion.
     *
     * @param {string} label - The new display label.
     * @param {boolean} updateUpcoming - Whether upcoming parade nights were requested to update.
     * @param {number} updatedNights - Count of updated upcoming parade nights.
     */
    function showRenameSuccessToast(label, updateUpcoming, updatedNights) {
        if (updateUpcoming && updatedNights > 0) {
            const nightWord = updatedNights === 1 ? 'night' : 'nights';
            Toast.show(`Updated to "${label}" and updated ${updatedNights} upcoming parade ${nightWord}.`, 'success');
        } else {
            Toast.show(`Updated to "${label}".`, 'success');
        }
    }

    /**
     * Confirms a config-backed item rename via dialog, saves programme_config, and optionally
     * propagates the rename to upcoming parade nights. Reverts local state if saving fails.
     *
     * @param {Object} params
     * @returns {Promise<boolean>} True if saved, false if cancelled or failed.
     */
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

    // --- Uniforms ---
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

    document.getElementById('btn-add-uniform').addEventListener('click', () => {
        const name = document.getElementById('new-uniform-name').value.trim();
        const color = document.getElementById('new-uniform-color').value;
        if (name) {
            if (!progConfig.uniforms) progConfig.uniforms = [];
            progConfig.uniforms.push({ name, color });
            document.getElementById('new-uniform-name').value = '';
            renderUniforms();
        }
    });

    // --- Activities ---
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

    document.getElementById('btn-add-activity').addEventListener('click', () => {
        const name = document.getElementById('new-activity-name').value.trim();
        const color = document.getElementById('new-activity-color').value;
        if (name) {
            if (!progConfig.activity_types) progConfig.activity_types = [];
            progConfig.activity_types.push({ name, color });
            document.getElementById('new-activity-name').value = '';
            renderActivityTypes();
        }
    });

    // --- Classifications ---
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

    document.getElementById('btn-add-classification').addEventListener('click', () => {
        const cls = document.getElementById('new-classification-name').value.trim();
        if (cls) {
            if (!progConfig.classifications) progConfig.classifications = [];
            progConfig.classifications.push(cls);
            document.getElementById('new-classification-name').value = '';
            renderClassifications();
        }
    });

    // --- Parade Nights ---
    function renderParadeNights() {
        const container = document.getElementById('parade-nights-list');
        container.innerHTML = '';
        container.style.display = 'flex';
        container.style.flexWrap = 'wrap';
        container.style.gap = 'var(--space-sm)';

        const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
        if (!progConfig.parade_nights) progConfig.parade_nights = [];

        days.forEach(day => {
            const isActive = progConfig.parade_nights.includes(day);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn';
            btn.style.borderRadius = '50px';
            btn.style.padding = '0.5rem 1rem';
            btn.style.transition = 'all 0.2s ease';

            if (isActive) {
                btn.style.background = 'var(--color-primary)';
                btn.style.color = '#fff';
                btn.style.border = '1px solid var(--color-primary)';
            } else {
                btn.style.background = '#f0f0f0';
                btn.style.color = 'var(--color-text)';
                btn.style.border = '1px solid #ccc';
            }

            btn.innerHTML = `<span style="font-weight: 500;">${day}</span>`;

            btn.addEventListener('click', async () => {
                const previousDays = [...progConfig.parade_nights];
                if (progConfig.parade_nights.includes(day)) {
                    progConfig.parade_nights = progConfig.parade_nights.filter(d => d !== day);
                } else {
                    progConfig.parade_nights.push(day);
                }

                // Sort array to keep chronological order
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

    // --- Main ---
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

        // Instantiate Staff Manager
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

        // Instantiate NCO Manager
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
                const orderedIds = newArr.map(nco => nco.id);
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

    btnSave.addEventListener('click', async () => {
        const originalText = btnSave.innerHTML;
        btnSave.innerHTML = '<span class="material-symbols-outlined" style="animation: spin 2s linear infinite;">autorenew</span> Saving...';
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

});