// js/admin.js - Admin Panel Coordinator
import { apiFetch } from "./api.js";
import { initMapLocationsAdmin, refreshMapLocationsAdmin } from "./admin/squadron-maps-admin.js";
import { initOrgChartsAdmin, refreshOrgChartsAdmin } from "./admin/squadron-org-charts-admin.js";
import { initFlightsAdmin, refreshFlightsAdmin } from "./admin/squadron-flights-admin.js";
import { initSlidesAdmin } from "./admin/slides-admin.js";
import { initMediaAdmin } from "./admin/media-admin.js";
import { initSettingsAdmin } from "./admin/settings-admin.js";
import { initUsersRolesAdmin } from "./admin/users-roles-admin.js";
import { createAwardsAdmin } from "./admin/awards-admin.js";
import { initProgrammeAdmin } from "./admin/programme-admin.js";

document.addEventListener('DOMContentLoaded', () => {
    const loginSection = document.getElementById('login-section');
    const adminSection = document.getElementById('admin-section');
    const loginForm = document.getElementById('login-form');
    const btnLogout = document.getElementById('btn-admin-logout');

    let currentUserPermissions = [];
    const getPermissions = () => currentUserPermissions;

    const slidesAdmin = initSlidesAdmin();
    const mediaAdmin = initMediaAdmin();
    const settingsAdmin = initSettingsAdmin({ getPermissions });
    const usersRolesAdmin = initUsersRolesAdmin({ getPermissions });
    const awardsAdmin = createAwardsAdmin();
    initProgrammeAdmin();

    // --- Subtabs Logic ---
    const subTabBtns = document.querySelectorAll('.sub-tab-btn');
    const subTabContents = document.querySelectorAll('.sub-tab-content');

    function switchSubTab(targetId) {
        subTabContents.forEach((c) => c.classList.add('hidden'));
        subTabBtns.forEach((b) => b.classList.remove('active'));
        const targetEl = document.getElementById(targetId);
        if (targetEl) targetEl.classList.remove('hidden');
        const btnEl = document.querySelector(`.sub-tab-btn[data-subtarget="${targetId}"]`);
        if (btnEl) btnEl.classList.add('active');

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

    subTabBtns.forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            switchSubTab(btn.getAttribute('data-subtarget'));
        });
    });

    const urlParamsSub = new URLSearchParams(window.location.search);
    if (urlParamsSub.has('subtab')) {
        const target = `subtab-${urlParamsSub.get('subtab')}`;
        if (document.getElementById(target)) switchSubTab(target);
    }

    // --- Tabs Logic ---
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    function switchTab(targetId, updateUrl = true) {
        tabBtns.forEach((b) => b.classList.remove('active'));
        tabContents.forEach((c) => c.classList.add('hidden'));

        const btn = document.querySelector(`.tab-btn[data-target="${targetId}"]`);
        if (btn) btn.classList.add('active');
        const content = document.getElementById(targetId);
        if (content) {
            content.classList.remove('hidden');
            const subTabs = Array.from(content.querySelectorAll('.sub-tab-btn:not(.hidden)'));
            if (subTabs.length > 0) {
                const activeSubtab = content.querySelector('.sub-tab-btn.active:not(.hidden)');
                switchSubTab((activeSubtab || subTabs[0]).getAttribute('data-subtarget'));
            }
        }

        if (updateUrl) {
            const url = new URL(window.location);
            url.searchParams.set('tab', targetId);
            window.history.replaceState({}, '', url);
        }

        if (targetId === 'tab-images') {
            mediaAdmin.loadTags();
            mediaAdmin.loadAdminGallery(1);
        } else if (targetId === 'tab-awards' && currentUserPermissions.includes('edit_awards')) {
            awardsAdmin.loadAdminAwards();
        }
    }

    tabBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            switchTab(btn.getAttribute('data-target'));
        });
    });

    window.checkUrlTab = () => {
        const urlParams = new URLSearchParams(window.location.search);
        const tab = urlParams.get('tab');
        if (tab && document.getElementById(tab)) {
            switchTab(tab, false);
        }
    };

    // --- Authentication Gate ---
    async function checkAuth() {
        try {
            const res = await apiFetch('api/auth.php?action=status');
            const headerTitle = document.getElementById('header-title');
            if (res && res.logged_in) {
                currentUserPermissions = res.permissions || [];
                loginSection.classList.add('hidden');
                adminSection.classList.remove('hidden');
                if (headerTitle) headerTitle.textContent = 'Admin';

                const canEditSlides = currentUserPermissions.includes('edit_slides');
                document.getElementById('tab-btn-slides')?.classList.toggle('hidden', !canEditSlides);
                document.getElementById('tab-btn-images')?.classList.toggle('hidden', !canEditSlides);
                document.getElementById('tab-btn-programme')?.classList.toggle('hidden', !currentUserPermissions.includes('edit_programme'));
                document.getElementById('tab-btn-settings')?.classList.toggle('hidden', !currentUserPermissions.includes('manage_settings'));

                if (canEditSlides) {
                    slidesAdmin.loadSets();
                }

                const awardsTabBtn = document.getElementById('tab-btn-awards');
                if (awardsTabBtn) {
                    if (currentUserPermissions.includes('edit_awards')) {
                        awardsTabBtn.classList.remove('hidden');
                        awardsAdmin.initAwardsAdmin();
                    } else {
                        awardsTabBtn.classList.add('hidden');
                    }
                }

                const canEditSquadron = currentUserPermissions.includes('edit_squadron_info');
                const canEditFlights = currentUserPermissions.includes('edit_flights');
                document.getElementById('subtab-btn-map-locations')?.classList.toggle('hidden', !canEditSquadron);
                document.getElementById('subtab-btn-org-charts')?.classList.toggle('hidden', !canEditSquadron);
                document.getElementById('subtab-btn-flights')?.classList.toggle('hidden', !canEditFlights);
                document.getElementById('tab-btn-squadron')?.classList.toggle('hidden', !(canEditSquadron || canEditFlights));

                if (canEditSquadron) {
                    initMapLocationsAdmin();
                    initOrgChartsAdmin();
                }
                if (canEditFlights) {
                    initFlightsAdmin();
                }

                if (currentUserPermissions.includes('manage_users')) {
                    document.getElementById('tab-btn-users')?.classList.remove('hidden');
                    usersRolesAdmin.loadUsers();
                } else {
                    document.getElementById('tab-btn-users')?.classList.add('hidden');
                }

                if (currentUserPermissions.includes('manage_roles')) {
                    document.getElementById('subtab-btn-roles')?.classList.remove('hidden');
                    usersRolesAdmin.loadRolesMatrix();
                } else {
                    document.getElementById('subtab-btn-roles')?.classList.add('hidden');
                }

                const deviceKioskCard = document.getElementById('device-kiosk-settings-card');
                if (deviceKioskCard) {
                    if (currentUserPermissions.includes('set_kiosk')) {
                        deviceKioskCard.classList.remove('hidden');
                        settingsAdmin.renderDeviceKioskSettings();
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
                document.getElementById('username')?.focus();
            }
        } catch (e) {
            console.error('Auth error', e);
        }
    }

    loginForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;
        try {
            await apiFetch('api/auth.php?action=login', 'POST', { username, password });
            checkAuth();
        } catch (err) {
            // Toast handles error display via apiFetch
        }
    });

    btnLogout?.addEventListener('click', async () => {
        await apiFetch('api/auth.php?action=logout', 'POST');
        checkAuth();
    });

    checkAuth();
});