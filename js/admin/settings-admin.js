// js/admin/settings-admin.js
import { apiFetch } from '../api.js';
import { Toast } from '../components/Toast.js';
import { isLocalStorageKioskEnabled, setLocalStorageKiosk } from '../utils/kiosk.js';
import { ADMIN_CONFIG, renderList } from './list-helpers.js';

/**
 * Initializes the Settings admin tab (global config, device kiosk mode toggle, menu order manager).
 *
 * @param {{ getPermissions: () => Array<string> }} deps
 */
export function initSettingsAdmin({ getPermissions }) {
    let currentMenuOrder = [];
    let currentDefaultPage = 'displayboard';

    async function loadGlobalSettings() {
        try {
            const data = await apiFetch('api/settings.php?action=global_config');
            if (data) {
                const sidebarInput = document.getElementById('global-sidebar-text');
                const speedInput = document.getElementById('global-slide-speed');
                if (sidebarInput) sidebarInput.value = data.sidebarText || '';
                if (speedInput) speedInput.value = data.slideSpeed || 10;
            }
        } catch (e) {
            console.error('Failed to load global settings', e);
        }
    }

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
                const isDefault = routePage === currentDefaultPage;

                return `<span class="font-bold flex-1">${pageNames[page] || page}</span>
                        <label class="cursor-pointer text-sm transition-colors mr-sm" style="border-radius: 4px; padding: 4px 10px; display: inline-block; background: ${isDefault ? 'var(--color-secondary)' : 'transparent'}; color: ${isDefault ? 'white' : 'inherit'}; border: 1px solid ${isDefault ? 'var(--color-secondary)' : 'var(--color-border)'};">
                            <input type="radio" name="default_page_radio" value="${routePage}" ${isDefault ? 'checked' : ''} class="hidden">
                            Initial Page
                        </label>`;
            },
            bindEvents: (el) => {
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

    document.getElementById('btn-toggle-device-kiosk')?.addEventListener('click', async () => {
        const currentUserPermissions = getPermissions();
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

    return { loadGlobalSettings, renderDeviceKioskSettings, loadMenuOrderSettings };
}
