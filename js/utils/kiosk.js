// js/utils/kiosk.js

export const KIOSK_STORAGE_KEY = 'kiosk';
export const KIOSK_STORAGE_VALUE = 'kiosk';
export const KIOSK_EXIT_TAP_COUNT = 5;
export const KIOSK_EXIT_TAP_WINDOW_MS = 3000;

const FALSY_KIOSK_VALUES = ['0', 'false', 'off', 'no'];

/**
 * Parses the `kiosk` query parameter from a URL search string.
 *
 * @param {string} [search=''] - URL search string (e.g. `window.location.search`).
 * @returns {boolean|null} `true` or `false` if `?kiosk` is present, or `null` if absent.
 */
export function parseUrlKioskParam(search = '') {
    const params = new URLSearchParams(search);
    if (!params.has(KIOSK_STORAGE_KEY)) {
        return null;
    }
    const val = (params.get(KIOSK_STORAGE_KEY) || '').trim().toLowerCase();
    return !FALSY_KIOSK_VALUES.includes(val);
}

/**
 * Checks whether kiosk mode is enabled in `localStorage`.
 *
 * @param {Storage} [storage=globalThis.localStorage] - Storage interface to inspect.
 * @returns {boolean} True when localStorage `kiosk` is set to an enabled value (e.g. `'kiosk'`).
 */
export function isLocalStorageKioskEnabled(storage = globalThis.localStorage) {
    try {
        const raw = storage?.getItem(KIOSK_STORAGE_KEY);
        if (raw === null || raw === undefined) {
            return false;
        }
        const val = String(raw).trim().toLowerCase();
        return !['', ...FALSY_KIOSK_VALUES].includes(val);
    } catch (_) {
        return false;
    }
}

/**
 * Enables or disables device-local kiosk mode in `localStorage`.
 *
 * @param {boolean} enabled - Whether to enable (`'kiosk'`) or clear localStorage kiosk mode.
 * @param {Storage} [storage=globalThis.localStorage] - Storage interface to mutate.
 * @returns {boolean} True if storage was updated successfully, false otherwise.
 */
export function setLocalStorageKiosk(enabled, storage = globalThis.localStorage) {
    try {
        if (!storage) return false;
        if (enabled) {
            storage.setItem(KIOSK_STORAGE_KEY, KIOSK_STORAGE_VALUE);
        } else {
            storage.removeItem(KIOSK_STORAGE_KEY);
        }
        return true;
    } catch (_) {
        return false;
    }
}

/**
 * Resolves whether kiosk mode is enabled from URL parameters or `localStorage`.
 * Explicit URL `?kiosk` values take precedence over `localStorage`.
 *
 * @param {Object} [options]
 * @param {string} [options.search] - URL search string.
 * @param {Storage} [options.storage] - Storage interface.
 * @returns {boolean}
 */
export function resolveKioskMode({
    search = globalThis.location?.search ?? '',
    storage = globalThis.localStorage
} = {}) {
    const urlVal = parseUrlKioskParam(search);
    return urlVal !== null ? urlVal : isLocalStorageKioskEnabled(storage);
}

/**
 * Determines whether kiosk mode is currently active on the page.
 *
 * @param {Object} [options]
 * @param {Document} [options.doc] - Document to check for `body.kiosk-mode`.
 * @param {string} [options.search] - URL search string.
 * @param {Storage} [options.storage] - Storage interface.
 * @returns {boolean}
 */
export function isKioskModeActive({
    doc = globalThis.document,
    search = globalThis.location?.search ?? '',
    storage = globalThis.localStorage
} = {}) {
    return Boolean(doc?.body?.classList?.contains('kiosk-mode')) || resolveKioskMode({ search, storage });
}

/**
 * Attaches the hidden multi-tap logo gesture and authentication dialog for exiting kiosk mode.
 * Requires the authenticated user to hold the `set_kiosk` permission.
 *
 * @param {Object} config
 * @param {HTMLElement|null} config.logoEl - The squadron logo element (`#logo-container`).
 * @param {HTMLDialogElement|null} config.dialogEl - The native exit `<dialog>` element (`#kiosk-exit-dialog`).
 * @param {Function} config.isKioskActiveFn - Function returning whether kiosk mode is currently active.
 * @param {Function} config.apiFetchFn - API request wrapper (`apiFetch`).
 * @param {Storage} [config.storage=globalThis.localStorage] - Storage interface.
 * @param {Function} [config.onExitSuccess] - Callback executed after kiosk mode is cleared.
 * @param {number} [config.tapCount=5] - Number of taps within the time window to open the prompt.
 * @param {number} [config.tapWindowMs=3000] - Maximum interval between taps in milliseconds.
 */
export function setupKioskExitGesture({
    logoEl,
    dialogEl,
    isKioskActiveFn,
    apiFetchFn,
    storage = globalThis.localStorage,
    onExitSuccess,
    tapCount = KIOSK_EXIT_TAP_COUNT,
    tapWindowMs = KIOSK_EXIT_TAP_WINDOW_MS
}) {
    if (!logoEl || !dialogEl) return;

    const formEl = dialogEl.querySelector('#kiosk-exit-form');
    const usernameInput = dialogEl.querySelector('#kiosk-exit-username');
    const passwordInput = dialogEl.querySelector('#kiosk-exit-password');
    const errorEl = dialogEl.querySelector('#kiosk-exit-error');
    const cancelBtn = dialogEl.querySelector('#btn-cancel-kiosk-exit');
    const submitBtn = dialogEl.querySelector('#btn-confirm-kiosk-exit');

    // Light-dismiss backdrop fallback for browsers without native closedby="any" support
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
        const isOutside = (e) => {
            const rect = dialogEl.getBoundingClientRect();
            return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
        };
        let pressedOutside = false;
        dialogEl.addEventListener('pointerdown', (e) => {
            pressedOutside = isOutside(e);
        });
        dialogEl.addEventListener('pointerup', (e) => {
            if (pressedOutside && isOutside(e)) {
                closeDialog();
            }
            pressedOutside = false;
        });
    }

    const clearFormState = () => {
        if (usernameInput) usernameInput.value = '';
        if (passwordInput) passwordInput.value = '';
        if (errorEl) errorEl.textContent = '';
    };

    const openDialog = () => {
        if (typeof dialogEl.showModal === 'function') {
            if (!dialogEl.open) {
                dialogEl.showModal();
            }
        } else {
            dialogEl.setAttribute('open', '');
        }
    };

    const closeDialog = () => {
        if (typeof dialogEl.close === 'function') {
            if (dialogEl.open) {
                dialogEl.close();
            }
        } else {
            dialogEl.removeAttribute('open');
        }
    };

    let taps = 0;
    let tapTimer = null;

    logoEl.addEventListener('click', () => {
        if (typeof isKioskActiveFn === 'function' && !isKioskActiveFn()) {
            return;
        }

        taps += 1;
        if (tapTimer) {
            clearTimeout(tapTimer);
        }

        if (taps >= tapCount) {
            taps = 0;
            tapTimer = null;
            clearFormState();
            openDialog();
            if (usernameInput && typeof usernameInput.focus === 'function') {
                usernameInput.focus();
            }
            return;
        }

        tapTimer = setTimeout(() => {
            taps = 0;
            tapTimer = null;
        }, tapWindowMs);
    });

    if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
            clearFormState();
            closeDialog();
        });
    }

    if (formEl) {
        formEl.addEventListener('submit', async (e) => {
            e.preventDefault();

            const username = (usernameInput?.value || '').trim();
            const password = passwordInput?.value || '';

            if (!username || !password) {
                if (errorEl) {
                    errorEl.textContent = 'Username and password are required.';
                }
                return;
            }

            if (errorEl) errorEl.textContent = '';
            if (submitBtn) submitBtn.disabled = true;

            try {
                await apiFetchFn('api/auth.php?action=login', 'POST', { username, password });
            } catch (err) {
                if (errorEl) {
                    errorEl.textContent = err?.message || 'Invalid credentials.';
                }
                if (submitBtn) submitBtn.disabled = false;
                return;
            }

            try {
                const status = await apiFetchFn('api/auth.php?action=status');
                const canSetKiosk = Boolean(
                    status?.logged_in &&
                    Array.isArray(status.permissions) &&
                    status.permissions.includes('set_kiosk')
                );

                if (!canSetKiosk) {
                    // Ensure no authenticated session stays open on an unattended kiosk device
                    try {
                        await apiFetchFn('api/auth.php?action=logout', 'POST');
                    } catch (_) {
                        // Ignore logout errors while preserving error feedback
                    }
                    if (errorEl) {
                        errorEl.textContent = 'You do not have permission to exit kiosk mode on this device.';
                    }
                    if (submitBtn) submitBtn.disabled = false;
                    return;
                }

                setLocalStorageKiosk(false, storage);
                clearFormState();
                closeDialog();
                if (submitBtn) submitBtn.disabled = false;
                if (typeof onExitSuccess === 'function') {
                    onExitSuccess();
                }
            } catch (err) {
                if (errorEl) {
                    errorEl.textContent = err?.message || 'Failed to verify kiosk permissions.';
                }
                if (submitBtn) submitBtn.disabled = false;
            }
        });
    }
}
