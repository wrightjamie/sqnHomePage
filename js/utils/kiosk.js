// js/utils/kiosk.js

export const KIOSK_STORAGE_KEY = 'kiosk';
export const KIOSK_STORAGE_VALUE = 'kiosk';
export const KIOSK_EXIT_TAP_COUNT = 5;
export const KIOSK_EXIT_TAP_WINDOW_MS = 3000;
export const KIOSK_PAIRING_POLL_MS = 2000;

const FALSY_KIOSK_VALUES = ['0', 'false', 'off', 'no'];

/**
 * Builds the full approval URL encoded into the kiosk pairing QR code.
 *
 * @param {string} token - Pairing token returned by `api/kiosk_pairing.php?action=create`.
 * @param {string} [baseHref] - Current page URL used to resolve `index.php` on the same host/path.
 * @returns {string} Absolute approval URL pointing to `index.php?page=kiosk_approve&token=...`.
 */
export function buildKioskApproveUrl(
    token,
    baseHref = globalThis.location?.href ?? 'http://localhost/index.php'
) {
    const url = new URL('index.php', baseHref);
    url.search = '';
    url.hash = '';
    url.searchParams.set('page', 'kiosk_approve');
    url.searchParams.set('token', String(token || ''));
    return url.toString();
}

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
 * Attaches the hidden multi-tap logo gesture and dialog for enabling or exiting kiosk mode.
 * Opens a QR phone-approval flow (with collapsible on-device credential fallback) requiring `set_kiosk`.
 *
 * @param {Object} config
 * @param {HTMLElement|null} config.logoEl - The squadron logo element (`#logo-container`).
 * @param {HTMLDialogElement|null} config.dialogEl - The native kiosk `<dialog>` element (`#kiosk-exit-dialog`).
 * @param {Function} config.isKioskActiveFn - Function returning whether kiosk mode is currently active.
 * @param {Function} [config.isGestureAllowedFn] - Optional guard returning whether the 5-tap gesture is currently permitted.
 * @param {Function} config.apiFetchFn - API request wrapper (`apiFetch`).
 * @param {Storage} [config.storage=globalThis.localStorage] - Storage interface.
 * @param {Function} [config.onEnableSuccess] - Callback executed after kiosk mode is enabled.
 * @param {Function} [config.onExitSuccess] - Callback executed after kiosk mode is cleared.
 * @param {Function} [config.onReloadPage] - Callback executed when the user clicks Refresh Page in the kiosk dialog.
 * @param {Function} [config.qrCodeFactory] - Optional factory returning an object with `.svg()` for testing.
 * @param {number} [config.pollIntervalMs=2000] - Interval in milliseconds between status polls.
 * @param {string} [config.locationHref] - Optional base URL override for constructing the QR link.
 * @param {number} [config.tapCount=5] - Number of taps within the time window to open the prompt.
 * @param {number} [config.tapWindowMs=3000] - Maximum interval between taps in milliseconds.
 */
export function setupKioskExitGesture({
    logoEl,
    dialogEl,
    isKioskActiveFn,
    isGestureAllowedFn = () => true,
    apiFetchFn,
    storage = globalThis.localStorage,
    onEnableSuccess,
    onExitSuccess,
    onReloadPage = () => globalThis.window?.location?.reload(),
    qrCodeFactory,
    pollIntervalMs = KIOSK_PAIRING_POLL_MS,
    locationHref,
    tapCount = KIOSK_EXIT_TAP_COUNT,
    tapWindowMs = KIOSK_EXIT_TAP_WINDOW_MS
}) {
    if (!logoEl || !dialogEl) return;

    const titleEl = dialogEl.querySelector('#kiosk-exit-dialog-title');
    const descEl = dialogEl.querySelector('#kiosk-dialog-desc');
    const qrDetailsEl = dialogEl.querySelector('#kiosk-qr-details');
    const qrCodeEl = dialogEl.querySelector('#kiosk-qr-code');
    const qrStatusEl = dialogEl.querySelector('#kiosk-qr-status');
    const qrHintEl = dialogEl.querySelector('#kiosk-qr-localhost-hint');
    const refreshQrBtn = dialogEl.querySelector('#btn-refresh-kiosk-qr');
    const manualDetailsEl = dialogEl.querySelector('#kiosk-manual-login');

    const formEl = dialogEl.querySelector('#kiosk-exit-form');
    const usernameInput = dialogEl.querySelector('#kiosk-exit-username');
    const passwordInput = dialogEl.querySelector('#kiosk-exit-password');
    const errorEl = dialogEl.querySelector('#kiosk-exit-error');
    const reloadPageBtn = dialogEl.querySelector('#btn-reload-kiosk-page');
    const cancelBtn = dialogEl.querySelector('#btn-cancel-kiosk-exit');
    const submitBtn = dialogEl.querySelector('#btn-confirm-kiosk-exit');

    let targetMode = 'disable';
    let sessionSeq = 0;
    let pollTimer = null;
    let activeToken = null;

    const clearFormState = () => {
        if (usernameInput) usernameInput.value = '';
        if (passwordInput) passwordInput.value = '';
        if (errorEl) errorEl.textContent = '';
        if (reloadPageBtn) reloadPageBtn.disabled = false;
    };

    const stopQrPairing = ({ cancelRemote = false } = {}) => {
        sessionSeq += 1;
        if (pollTimer) {
            clearTimeout(pollTimer);
            pollTimer = null;
        }
        const tokenToCancel = activeToken;
        activeToken = null;
        if (cancelRemote && tokenToCancel && typeof apiFetchFn === 'function') {
            Promise.resolve(
                apiFetchFn('api/kiosk_pairing.php?action=cancel', 'POST', { token: tokenToCancel })
            ).catch(() => {});
        }
    };

    const applyDialogLabels = (mode) => {
        if (mode === 'enable') {
            if (titleEl) titleEl.textContent = 'Enable Kiosk Mode';
            if (descEl) descEl.textContent = 'Approve from your phone or sign in on this device to lock it into Kiosk Mode.';
            if (submitBtn) submitBtn.textContent = 'Enable Kiosk Mode';
        } else {
            if (titleEl) titleEl.textContent = 'Exit Kiosk Mode';
            if (descEl) descEl.textContent = 'Approve from your phone or sign in on this device to exit Kiosk Mode.';
            if (submitBtn) submitBtn.textContent = 'Exit Kiosk Mode';
        }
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
            } else {
                stopQrPairing({ cancelRemote: true });
            }
        } else {
            dialogEl.removeAttribute('open');
            stopQrPairing({ cancelRemote: true });
        }
    };

    dialogEl.addEventListener('close', () => {
        clearFormState();
        stopQrPairing({ cancelRemote: true });
    });

    // Exclusive <details name> fallback for browsers (and JSDOM) without native HTMLDetailsElement.prototype.name
    if (typeof HTMLDetailsElement !== 'undefined' && !Object.hasOwn(HTMLDetailsElement.prototype, 'name')) {
        dialogEl.addEventListener('toggle', (event) => {
            const details = event.target;
            if (!(details instanceof HTMLDetailsElement) || !details.open || !details.hasAttribute('name')) {
                return;
            }
            const groupName = details.getAttribute('name');
            for (const other of dialogEl.querySelectorAll('details[name]')) {
                if (other !== details && other.getAttribute('name') === groupName) {
                    other.open = false;
                }
            }
        }, { capture: true });
    }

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

    const completeKioskToggle = async (mode) => {
        activeToken = null;
        stopQrPairing({ cancelRemote: false });

        if (mode === 'enable') {
            setLocalStorageKiosk(true, storage);
            if (typeof apiFetchFn === 'function') {
                try {
                    await apiFetchFn('api/auth.php?action=logout', 'POST');
                } catch (_) {
                    // Continue entering kiosk mode even if logout request fails
                }
            }
            clearFormState();
            closeDialog();
            if (typeof onEnableSuccess === 'function') {
                onEnableSuccess();
            }
            return;
        }

        setLocalStorageKiosk(false, storage);
        clearFormState();
        closeDialog();
        if (typeof onExitSuccess === 'function') {
            onExitSuccess();
        }
    };

    const renderQrSvg = (approveUrl) => {
        if (!qrCodeEl) return;

        let fgColor = '#002F5F';
        let bgColor = '#FFFFFF';
        if (typeof globalThis.getComputedStyle === 'function' && globalThis.document?.documentElement) {
            const styles = globalThis.getComputedStyle(globalThis.document.documentElement);
            fgColor = styles.getPropertyValue('--color-primary').trim() || fgColor;
            bgColor = styles.getPropertyValue('--raf-white').trim() || bgColor;
        }

        const createQr = typeof qrCodeFactory === 'function'
            ? qrCodeFactory
            : (opts) => (typeof globalThis.QRCode === 'function' ? new globalThis.QRCode(opts) : null);

        const qr = createQr({
            content: approveUrl,
            padding: 2,
            width: 220,
            height: 220,
            color: fgColor,
            background: bgColor,
            ecl: 'M',
            join: true
        });

        if (qr && typeof qr.svg === 'function') {
            qrCodeEl.innerHTML = qr.svg({ container: 'svg-viewbox' });
        } else {
            qrCodeEl.textContent = approveUrl;
        }
    };

    const pollPairingStatus = async (seq, token, mode) => {
        if (seq !== sessionSeq || !token || token !== activeToken || typeof apiFetchFn !== 'function') {
            return;
        }

        try {
            const statusData = await apiFetchFn(`api/kiosk_pairing.php?action=status&token=${encodeURIComponent(token)}`);
            if (seq !== sessionSeq || token !== activeToken) {
                return;
            }

            if (statusData?.status === 'approved') {
                await completeKioskToggle(mode);
                return;
            }

            if (['expired', 'cancelled', 'invalid', 'consumed'].includes(statusData?.status)) {
                activeToken = null;
                pollTimer = null;
                sessionSeq += 1;
                if (qrStatusEl) {
                    qrStatusEl.textContent = statusData.status === 'expired'
                        ? 'QR code expired. Generate a new code to try again.'
                        : 'QR request is no longer active.';
                }
                if (refreshQrBtn) {
                    refreshQrBtn.classList.remove('hidden');
                }
                return;
            }
        } catch (_) {
            // Keep polling on transient network errors while dialog remains open
            if (seq !== sessionSeq || token !== activeToken) {
                return;
            }
        }

        if (seq === sessionSeq && token === activeToken) {
            pollTimer = setTimeout(() => {
                pollPairingStatus(seq, token, mode);
            }, pollIntervalMs);
        }
    };

    const startQrPairing = async (mode) => {
        stopQrPairing({ cancelRemote: true });
        const seq = ++sessionSeq;

        if (qrCodeEl) qrCodeEl.innerHTML = '';
        if (qrStatusEl) qrStatusEl.textContent = 'Generating QR code...';
        if (qrHintEl) {
            qrHintEl.textContent = '';
            qrHintEl.classList.add('hidden');
        }
        if (refreshQrBtn) refreshQrBtn.classList.add('hidden');

        if (typeof apiFetchFn !== 'function') {
            if (qrStatusEl) qrStatusEl.textContent = 'QR pairing is unavailable.';
            return;
        }

        try {
            const created = await apiFetchFn('api/kiosk_pairing.php?action=create', 'POST', { mode });
            if (seq !== sessionSeq) {
                if (created?.token) {
                    Promise.resolve(
                        apiFetchFn('api/kiosk_pairing.php?action=cancel', 'POST', { token: created.token })
                    ).catch(() => {});
                }
                return;
            }

            if (!created?.token) {
                if (qrStatusEl) qrStatusEl.textContent = 'Could not generate a QR pairing code.';
                if (refreshQrBtn) refreshQrBtn.classList.remove('hidden');
                return;
            }

            activeToken = created.token;
            const approveUrl = buildKioskApproveUrl(activeToken, locationHref);
            renderQrSvg(approveUrl);

            try {
                const parsedHost = new URL(approveUrl).hostname;
                if (qrHintEl && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsedHost)) {
                    qrHintEl.textContent = 'Note: This board is using localhost, which a phone cannot reach over the network.';
                    qrHintEl.classList.remove('hidden');
                }
            } catch (_) {
                // Ignore URL parsing issues
            }

            if (qrStatusEl) qrStatusEl.textContent = 'Waiting for phone approval...';
            pollTimer = setTimeout(() => {
                pollPairingStatus(seq, activeToken, mode);
            }, pollIntervalMs);
        } catch (err) {
            if (seq !== sessionSeq) return;
            if (qrStatusEl) {
                qrStatusEl.textContent = err?.message || 'Unable to generate QR code.';
            }
            if (refreshQrBtn) {
                refreshQrBtn.classList.remove('hidden');
            }
        }
    };

    if (refreshQrBtn) {
        refreshQrBtn.addEventListener('click', () => {
            startQrPairing(targetMode);
        });
    }

    let taps = 0;
    let tapTimer = null;

    logoEl.addEventListener('click', () => {
        if (typeof isGestureAllowedFn === 'function' && !isGestureAllowedFn()) {
            return;
        }

        taps += 1;
        if (tapTimer) {
            clearTimeout(tapTimer);
        }

        if (taps >= tapCount) {
            taps = 0;
            tapTimer = null;
            targetMode = (typeof isKioskActiveFn === 'function' && isKioskActiveFn()) ? 'disable' : 'enable';
            applyDialogLabels(targetMode);
            if (qrDetailsEl) {
                qrDetailsEl.open = true;
            }
            if (manualDetailsEl) {
                manualDetailsEl.open = false;
            }
            clearFormState();
            openDialog();
            startQrPairing(targetMode);
            return;
        }

        tapTimer = setTimeout(() => {
            taps = 0;
            tapTimer = null;
        }, tapWindowMs);
    });

    if (reloadPageBtn) {
        reloadPageBtn.addEventListener('click', async () => {
            reloadPageBtn.disabled = true;
            const tokenToCancel = activeToken;
            activeToken = null;
            stopQrPairing({ cancelRemote: false });
            clearFormState();
            closeDialog();
            if (tokenToCancel && typeof apiFetchFn === 'function') {
                try {
                    await apiFetchFn('api/kiosk_pairing.php?action=cancel', 'POST', { token: tokenToCancel });
                } catch (_) {
                    // Continue reloading even if token cancel fails
                }
            }
            if (typeof onReloadPage === 'function') {
                onReloadPage();
            }
        });
    }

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
                        errorEl.textContent = targetMode === 'enable'
                            ? 'You do not have permission to enable kiosk mode on this device.'
                            : 'You do not have permission to exit kiosk mode on this device.';
                    }
                    if (submitBtn) submitBtn.disabled = false;
                    return;
                }

                await completeKioskToggle(targetMode);
                if (submitBtn) submitBtn.disabled = false;
            } catch (err) {
                if (errorEl) {
                    errorEl.textContent = err?.message || 'Failed to verify kiosk permissions.';
                }
                if (submitBtn) submitBtn.disabled = false;
            }
        });
    }
}
