import { apiFetch } from './api.js';

/**
 * Initializes the phone QR kiosk pairing approval workflow.
 *
 * @param {Object} [options]
 * @param {Function} [options.apiFetchFn=apiFetch] - API fetch helper.
 * @param {string} [options.search=window.location.search] - URL query string containing `token`.
 * @param {Document} [options.doc=document] - Document containing the approval UI panels.
 * @returns {Promise<void>}
 */
export async function initKioskApprovePage({
    apiFetchFn = apiFetch,
    search = window.location.search,
    doc = document
} = {}) {
    const panels = {
        loading: doc.getElementById('kiosk-approve-loading'),
        error: doc.getElementById('kiosk-approve-error-panel'),
        login: doc.getElementById('kiosk-approve-login-panel'),
        denied: doc.getElementById('kiosk-approve-denied-panel'),
        confirm: doc.getElementById('kiosk-approve-confirm-panel'),
        done: doc.getElementById('kiosk-approve-done-panel')
    };

    const showPanel = (name) => {
        for (const [key, el] of Object.entries(panels)) {
            if (el) {
                el.classList.toggle('hidden', key !== name);
            }
        }
    };

    const errorMsgEl = doc.getElementById('kiosk-approve-error-msg');
    const loginForm = doc.getElementById('kiosk-approve-login-form');
    const usernameInput = doc.getElementById('kiosk-approve-username');
    const passwordInput = doc.getElementById('kiosk-approve-password');
    const loginErrorEl = doc.getElementById('kiosk-approve-login-error');
    const loginBtn = doc.getElementById('btn-kiosk-approve-login');
    const loginSubtitle = doc.getElementById('kiosk-approve-login-subtitle');

    const deniedMsgEl = doc.getElementById('kiosk-approve-denied-msg');
    const switchAccountBtn = doc.getElementById('btn-kiosk-approve-switch-account');

    const confirmTitleEl = doc.getElementById('kiosk-approve-title');
    const confirmDescEl = doc.getElementById('kiosk-approve-desc');
    const confirmErrorEl = doc.getElementById('kiosk-approve-confirm-error');
    const confirmBtn = doc.getElementById('btn-kiosk-approve-confirm');
    const cancelBtn = doc.getElementById('btn-kiosk-approve-cancel');

    const doneTitleEl = doc.getElementById('kiosk-approve-done-title');
    const doneMsgEl = doc.getElementById('kiosk-approve-done-msg');

    const token = (new URLSearchParams(search).get('token') || '').trim();
    if (!token) {
        if (errorMsgEl) {
            errorMsgEl.textContent = 'No pairing token was provided. Scan the QR code on the display board again.';
        }
        showPanel('error');
        return;
    }

    let pendingAction = null;

    const showTokenError = (status) => {
        const messages = {
            expired: 'This QR pairing code has expired. Generate a new QR code on the display board.',
            consumed: 'This QR pairing code has already been used.',
            approved: 'This QR pairing code has already been approved.',
            cancelled: 'This QR pairing request was cancelled on the display board.'
        };
        if (errorMsgEl) {
            errorMsgEl.textContent = messages[status] || 'This QR pairing link is invalid or no longer active.';
        }
        showPanel('error');
    };

    const renderAuthState = (authStatus) => {
        if (!authStatus?.logged_in) {
            if (loginSubtitle) {
                loginSubtitle.textContent = pendingAction === 'enable'
                    ? 'Sign in with a Staff or Admin account to enable Kiosk Mode on the display board.'
                    : 'Sign in with a Staff or Admin account to exit Kiosk Mode on the display board.';
            }
            if (loginErrorEl) loginErrorEl.textContent = '';
            showPanel('login');
            return;
        }

        const perms = Array.isArray(authStatus.permissions) ? authStatus.permissions : [];
        if (!perms.includes('set_kiosk')) {
            if (deniedMsgEl) {
                const who = authStatus.display_name || authStatus.username || 'This account';
                deniedMsgEl.textContent = `${who} does not have permission to manage kiosk mode.`;
            }
            showPanel('denied');
            return;
        }

        if (confirmErrorEl) confirmErrorEl.textContent = '';
        if (pendingAction === 'enable') {
            if (confirmTitleEl) confirmTitleEl.textContent = 'Enable Kiosk Mode';
            if (confirmDescEl) confirmDescEl.textContent = 'Lock the waiting display board browser into slideshow-only Kiosk Mode?';
            if (confirmBtn) confirmBtn.textContent = 'Approve & Enable Kiosk Mode';
        } else {
            if (confirmTitleEl) confirmTitleEl.textContent = 'Exit Kiosk Mode';
            if (confirmDescEl) confirmDescEl.textContent = 'Unlock the waiting display board browser and exit Kiosk Mode?';
            if (confirmBtn) confirmBtn.textContent = 'Approve & Exit Kiosk Mode';
        }
        showPanel('confirm');
    };

    try {
        const [inspectData, authStatus] = await Promise.all([
            apiFetchFn(`api/kiosk_pairing.php?action=inspect&token=${encodeURIComponent(token)}`),
            apiFetchFn('api/auth.php?action=status')
        ]);

        if (!inspectData || inspectData.status !== 'pending') {
            showTokenError(inspectData?.status);
            return;
        }

        pendingAction = inspectData.action;
        renderAuthState(authStatus);
    } catch (err) {
        if (errorMsgEl) {
            errorMsgEl.textContent = err?.message || 'Unable to verify the pairing request.';
        }
        showPanel('error');
    }

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const username = (usernameInput?.value || '').trim();
            const password = passwordInput?.value || '';

            if (!username || !password) {
                if (loginErrorEl) loginErrorEl.textContent = 'Username and password are required.';
                return;
            }

            if (loginErrorEl) loginErrorEl.textContent = '';
            if (loginBtn) loginBtn.disabled = true;

            try {
                await apiFetchFn('api/auth.php?action=login', 'POST', { username, password });
                const authStatus = await apiFetchFn('api/auth.php?action=status');
                renderAuthState(authStatus);
            } catch (err) {
                if (loginErrorEl) loginErrorEl.textContent = err?.message || 'Invalid credentials.';
            } finally {
                if (loginBtn) loginBtn.disabled = false;
            }
        });
    }

    if (switchAccountBtn) {
        switchAccountBtn.addEventListener('click', async () => {
            switchAccountBtn.disabled = true;
            try {
                await apiFetchFn('api/auth.php?action=logout', 'POST');
            } catch (_) {
                // Show login panel regardless so another account can sign in
            } finally {
                switchAccountBtn.disabled = false;
            }
            if (usernameInput) usernameInput.value = '';
            if (passwordInput) passwordInput.value = '';
            renderAuthState({ logged_in: false, permissions: [] });
        });
    }

    if (confirmBtn) {
        confirmBtn.addEventListener('click', async () => {
            confirmBtn.disabled = true;
            if (cancelBtn) cancelBtn.disabled = true;
            if (confirmErrorEl) confirmErrorEl.textContent = '';

            try {
                const res = await apiFetchFn('api/kiosk_pairing.php?action=approve', 'POST', { token });
                const actionDone = res?.action || pendingAction;
                if (doneTitleEl) {
                    doneTitleEl.textContent = actionDone === 'enable' ? 'Kiosk Mode Enabled' : 'Kiosk Mode Disabled';
                }
                if (doneMsgEl) {
                    doneMsgEl.textContent = 'The display board will update automatically in a few seconds. You can close this page.';
                }
                showPanel('done');
            } catch (err) {
                try {
                    const [inspectData, authStatus] = await Promise.all([
                        apiFetchFn(`api/kiosk_pairing.php?action=inspect&token=${encodeURIComponent(token)}`),
                        apiFetchFn('api/auth.php?action=status')
                    ]);
                    if (!inspectData || inspectData.status !== 'pending') {
                        showTokenError(inspectData?.status);
                    } else if (!authStatus?.logged_in || !Array.isArray(authStatus.permissions) || !authStatus.permissions.includes('set_kiosk')) {
                        renderAuthState(authStatus);
                    } else if (confirmErrorEl) {
                        confirmErrorEl.textContent = err?.message || 'Failed to approve request.';
                    }
                } catch (_) {
                    if (confirmErrorEl) {
                        confirmErrorEl.textContent = err?.message || 'Failed to approve request.';
                    }
                }
            } finally {
                confirmBtn.disabled = false;
                if (cancelBtn) cancelBtn.disabled = false;
            }
        });
    }

    if (cancelBtn) {
        cancelBtn.addEventListener('click', async () => {
            cancelBtn.disabled = true;
            if (confirmBtn) confirmBtn.disabled = true;
            try {
                await apiFetchFn('api/kiosk_pairing.php?action=cancel', 'POST', { token });
            } catch (_) {
                // Ignore cancel errors and confirm locally
            }
            if (doneTitleEl) doneTitleEl.textContent = 'Request Cancelled';
            if (doneMsgEl) doneMsgEl.textContent = 'No changes were made to the display board.';
            showPanel('done');
        });
    }
}

document.addEventListener('DOMContentLoaded', () => {
    initKioskApprovePage();
});
