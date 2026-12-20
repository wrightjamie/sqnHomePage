import fs from 'fs';
import path from 'path';
import {
    KIOSK_STORAGE_KEY,
    KIOSK_STORAGE_VALUE,
    buildKioskApproveUrl,
    isLocalStorageKioskEnabled,
    setLocalStorageKiosk,
    resolveKioskMode,
    setupKioskExitGesture
} from '../../js/utils/kiosk.js';

describe('Display Board Kiosk (Slideshow-Only) Mode', () => {
    const root = path.resolve(__dirname, '../..');
    const phpTemplate = fs.readFileSync(path.join(root, 'pages/displayboard.php'), 'utf8');
    const menuTemplate = fs.readFileSync(path.join(root, 'components/menu.php'), 'utf8');
    const css = fs.readFileSync(path.join(root, 'css/pages/index.css'), 'utf8');
    const js = fs.readFileSync(path.join(root, 'js/display-board.js'), 'utf8')
        + '\n'
        + fs.readFileSync(path.join(root, 'js/displayboard/slides/programme-slide.js'), 'utf8');
    const adminTemplate = fs.readFileSync(path.join(root, 'pages/admin.php'), 'utf8');
    const adminJs = fs.readFileSync(path.join(root, 'js/admin.js'), 'utf8')
        + '\n'
        + fs.readFileSync(path.join(root, 'js/admin/settings-admin.js'), 'utf8');

    it('adds kiosk-mode body class and gates slideshow tabs in displayboard.php while keeping swoosh sidebar and controls menu', () => {
        expect(phpTemplate).toContain('$isKiosk = isKioskModeRequest();');
        expect(phpTemplate).toContain('class="kiosk-mode"');
        expect(phpTemplate).toContain('<header id="swoosh-sidebar">');
        expect(phpTemplate).toContain('<?php if (!$isKiosk): ?>');
        expect(phpTemplate).toContain("include 'components/menu.php'");
        expect(phpTemplate).toContain("include 'components/kiosk_guard.php'");
        expect(phpTemplate).toContain('id="kiosk-exit-dialog"');
        expect(phpTemplate).toContain('id="btn-reload-kiosk-page"');
    });

    it('gates navigation menu and user controls in menu.php while keeping slideshow playback controls', () => {
        expect(menuTemplate).toContain('$isKioskMode = !empty($isKiosk);');
        expect(menuTemplate).toContain('<?php if (!$isKioskMode): ?>');
        expect(menuTemplate).toContain('id="controls-wrapper"');
        expect(menuTemplate).toContain('id="btn-prev"');
        expect(menuTemplate).toContain('id="btn-pause-play"');
        expect(menuTemplate).toContain('id="btn-next"');
    });

    it('hides nav menu, user controls, and slide tabs via CSS while keeping playback and programme date controls visible', () => {
        expect(css).toContain('body.kiosk-mode #top-right-controls');
        expect(css).toContain('body.kiosk-mode #bottom-right-controls .hamburger-menu');
        expect(css).toContain('body.kiosk-mode #slideshow-menu');
        expect(css).toMatch(/body\.kiosk-mode\s+#logo-container\s*\{[^}]*pointer-events:\s*auto/);
        expect(css).not.toContain('body.kiosk-mode .prog-nav-btn');
        expect(css).not.toMatch(/body\.kiosk-mode\s+#bottom-right-controls\s*,/);

        const kioskSection = css.slice(css.indexOf('/* Kiosk (slideshow-only) mode */'));
        expect(kioskSection).toContain('dialog.kiosk-exit-dialog');
        expect(kioskSection).toContain('overscroll-behavior: contain');
        expect(kioskSection).toContain('::details-content');
        expect(kioskSection).toContain('interpolate-size: allow-keywords');
        expect(kioskSection).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    });

    it('registers phone approval route and exclusive details accordion markup cleanly without hex colors', () => {
        const routerPhp = fs.readFileSync(path.join(root, 'index.php'), 'utf8');
        const approvePhp = fs.readFileSync(path.join(root, 'pages/kiosk_approve.php'), 'utf8');
        const approveCss = fs.readFileSync(path.join(root, 'css/pages/kiosk-approve.css'), 'utf8');

        expect(routerPhp).toContain("'kiosk_approve'");
        expect(approvePhp).not.toContain('kiosk_guard.php');
        expect(approvePhp).toContain('js/kiosk-approve.js');
        expect(approveCss).not.toMatch(/#[0-9a-fA-F]{3,8}/);

        expect(phpTemplate).toContain('id="kiosk-qr-details"');
        expect(phpTemplate).toContain('id="kiosk-qr-code"');
        expect(phpTemplate).toContain('id="kiosk-manual-login"');
        expect(phpTemplate.match(/name="kiosk-auth-method"/g)).toHaveLength(2);
        expect(css).toMatch(/#logo-container\s*\{[^}]*pointer-events:\s*auto/);
    });

    it('guards optional DOM elements and keeps programme date navigation enabled in display-board.js', () => {
        const galleryModalJs = fs.readFileSync(path.join(root, 'js/components/GalleryModal.js'), 'utf8');
        expect(js).toContain('isKioskMode');
        expect(galleryModalJs).toContain("document.getElementById('gallery-pagination')");
        expect(js).toContain('if (isKioskMode || !menu) return;');
        expect(js).toContain('if (isKioskMode) return;');
        expect(js).not.toContain('!isKioskMode && prevDate');
        expect(js).not.toContain('!isKioskMode && nextDate');
    });

    it('gates Device Kiosk Mode card in admin panel behind set_kiosk permission', () => {
        expect(adminTemplate).toContain('id="device-kiosk-settings-card"');
        expect(adminTemplate).toContain('id="btn-toggle-device-kiosk"');
        expect(adminJs).toContain("currentUserPermissions.includes('set_kiosk')");
        expect(adminJs).toContain('device-kiosk-settings-card');
    });

    it('includes localStorage kiosk redirect guard on non-admin viewer pages', () => {
        for (const pageFile of ['pages/home.php', 'pages/programme.php', 'pages/documents.php', 'pages/profile.php']) {
            const content = fs.readFileSync(path.join(root, pageFile), 'utf8');
            expect(content).toContain("include 'components/kiosk_guard.php'");
        }
    });

    it('upgrades localStorage kiosk sessions without ?kiosk param to ?page=displayboard&kiosk=1 for server-side asset stripping', () => {
        const guardPhp = fs.readFileSync(path.join(root, 'components/kiosk_guard.php'), 'utf8');
        expect(guardPhp).toContain('var hasUrlKiosk');
        expect(guardPhp).toContain("window.location.replace('index.php?page=displayboard&kiosk=1')");
        expect(js).toContain("window.location.href = 'index.php?page=displayboard&kiosk=1'");
        expect(adminJs).toContain("window.location.href = 'index.php?page=displayboard&kiosk=1'");
    });
});

describe('Kiosk Utility & 5-Tap Logo Exit Gesture', () => {
    beforeEach(() => {
        localStorage.clear();
        jest.useRealTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('persists and clears localStorage kiosk key using setLocalStorageKiosk and isLocalStorageKioskEnabled', () => {
        expect(isLocalStorageKioskEnabled()).toBe(false);

        expect(setLocalStorageKiosk(true)).toBe(true);
        expect(localStorage.getItem(KIOSK_STORAGE_KEY)).toBe(KIOSK_STORAGE_VALUE);
        expect(isLocalStorageKioskEnabled()).toBe(true);

        expect(setLocalStorageKiosk(false)).toBe(true);
        expect(localStorage.getItem(KIOSK_STORAGE_KEY)).toBeNull();
        expect(isLocalStorageKioskEnabled()).toBe(false);
    });

    it('resolves kiosk mode with explicit URL param taking precedence over localStorage', () => {
        setLocalStorageKiosk(true);
        expect(resolveKioskMode({ search: '' })).toBe(true);
        expect(resolveKioskMode({ search: '?kiosk=0' })).toBe(false);
        expect(resolveKioskMode({ search: '?kiosk=false' })).toBe(false);

        setLocalStorageKiosk(false);
        expect(resolveKioskMode({ search: '' })).toBe(false);
        expect(resolveKioskMode({ search: '?kiosk=1' })).toBe(true);
        expect(resolveKioskMode({ search: '?kiosk' })).toBe(true);
    });

    describe('setupKioskExitGesture & QR Pairing', () => {
        let logoEl;
        let dialogEl;
        let titleEl;
        let descEl;
        let qrDetailsEl;
        let qrCodeEl;
        let qrStatusEl;
        let qrHintEl;
        let refreshQrBtn;
        let manualDetailsEl;
        let formEl;
        let usernameInput;
        let passwordInput;
        let errorEl;
        let reloadPageBtn;
        let cancelBtn;
        let submitBtn;

        const buildDom = () => {
            document.body.innerHTML = `
                <div id="logo-container"><img src="images/rafac-logo.svg" alt="RAF Air Cadets"></div>
                <dialog id="kiosk-exit-dialog">
                    <div class="kiosk-dialog-body">
                        <h2 id="kiosk-exit-dialog-title">Kiosk Mode</h2>
                        <p id="kiosk-dialog-desc"></p>
                        <div class="kiosk-accordion">
                            <details id="kiosk-qr-details" name="kiosk-auth-method" open>
                                <summary>Approve with phone (QR code)</summary>
                                <div id="kiosk-qr-section">
                                    <div id="kiosk-qr-code"></div>
                                    <p id="kiosk-qr-status"></p>
                                    <p id="kiosk-qr-localhost-hint" class="hidden"></p>
                                    <button type="button" id="btn-refresh-kiosk-qr" class="hidden">Generate New QR Code</button>
                                </div>
                            </details>
                            <details id="kiosk-manual-login" name="kiosk-auth-method">
                                <summary>Sign in on this device</summary>
                                <form id="kiosk-exit-form">
                                    <input type="text" id="kiosk-exit-username">
                                    <input type="password" id="kiosk-exit-password">
                                    <p id="kiosk-exit-error"></p>
                                    <button type="submit" id="btn-confirm-kiosk-exit">Exit Kiosk Mode</button>
                                </form>
                            </details>
                        </div>
                        <button type="button" id="btn-reload-kiosk-page">Refresh Page</button>
                        <button type="button" id="btn-cancel-kiosk-exit">Close</button>
                    </div>
                </dialog>
            `;
            logoEl = document.getElementById('logo-container');
            dialogEl = document.getElementById('kiosk-exit-dialog');
            titleEl = document.getElementById('kiosk-exit-dialog-title');
            descEl = document.getElementById('kiosk-dialog-desc');
            qrDetailsEl = document.getElementById('kiosk-qr-details');
            qrCodeEl = document.getElementById('kiosk-qr-code');
            qrStatusEl = document.getElementById('kiosk-qr-status');
            qrHintEl = document.getElementById('kiosk-qr-localhost-hint');
            refreshQrBtn = document.getElementById('btn-refresh-kiosk-qr');
            manualDetailsEl = document.getElementById('kiosk-manual-login');
            formEl = document.getElementById('kiosk-exit-form');
            usernameInput = document.getElementById('kiosk-exit-username');
            passwordInput = document.getElementById('kiosk-exit-password');
            errorEl = document.getElementById('kiosk-exit-error');
            reloadPageBtn = document.getElementById('btn-reload-kiosk-page');
            cancelBtn = document.getElementById('btn-cancel-kiosk-exit');
            submitBtn = document.getElementById('btn-confirm-kiosk-exit');
        };

        const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

        it('closes the QR details panel when the login details panel opens and vice versa', async () => {
            buildDom();
            const apiFetchMock = jest.fn().mockResolvedValue({ token: '0'.repeat(48), action: 'enable' });

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => false,
                apiFetchFn: apiFetchMock,
                qrCodeFactory: () => ({ svg: () => '<svg></svg>' }),
                pollIntervalMs: 60000
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            await flushPromises();

            expect(qrDetailsEl.open).toBe(true);
            expect(manualDetailsEl.open).toBe(false);

            // Opening manual login closes QR section (hiding the QR code)
            manualDetailsEl.open = true;
            manualDetailsEl.dispatchEvent(new Event('toggle'));
            expect(manualDetailsEl.open).toBe(true);
            expect(qrDetailsEl.open).toBe(false);

            // Re-opening QR section closes manual login
            qrDetailsEl.open = true;
            qrDetailsEl.dispatchEvent(new Event('toggle'));
            expect(qrDetailsEl.open).toBe(true);
            expect(manualDetailsEl.open).toBe(false);

            cancelBtn.click();
        });

        it('builds approval URL relative to the current host path', () => {
            expect(buildKioskApproveUrl('abc123', 'http://192.168.1.25/sqn/index.php?page=displayboard'))
                .toBe('http://192.168.1.25/sqn/index.php?page=kiosk_approve&token=abc123');
        });

        it('does not open dialog when gesture is disallowed (e.g., edit mode)', () => {
            buildDom();
            const apiFetchMock = jest.fn();

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => false,
                isGestureAllowedFn: () => false,
                apiFetchFn: apiFetchMock
            });

            for (let i = 0; i < 6; i++) {
                logoEl.click();
            }

            expect(dialogEl.hasAttribute('open')).toBe(false);
            expect(apiFetchMock).not.toHaveBeenCalled();
        });

        it('opens dialog in enable mode when kiosk is inactive and renders a QR pairing SVG', async () => {
            jest.useFakeTimers();
            buildDom();
            const token = 'a'.repeat(48);
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ token, action: 'enable', expires_in: 300 })
                .mockResolvedValue({ status: 'pending' });
            const qrFactory = jest.fn(() => ({ svg: () => '<svg data-testid="qr-svg"></svg>' }));

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => false,
                apiFetchFn: apiFetchMock,
                qrCodeFactory: qrFactory,
                locationHref: 'http://localhost:8000/index.php?page=displayboard'
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            await Promise.resolve();
            await Promise.resolve();

            expect(dialogEl.hasAttribute('open')).toBe(true);
            expect(titleEl.textContent).toBe('Enable Kiosk Mode');
            expect(submitBtn.textContent).toBe('Enable Kiosk Mode');
            expect(apiFetchMock).toHaveBeenCalledWith('api/kiosk_pairing.php?action=create', 'POST', { mode: 'enable' });
            expect(qrFactory).toHaveBeenCalledWith(expect.objectContaining({
                content: `http://localhost:8000/index.php?page=kiosk_approve&token=${token}`,
                color: 'var(--qr-fg)',
                background: 'var(--qr-bg)'
            }));
            expect(qrCodeEl.innerHTML).toContain('data-testid="qr-svg"');
            expect(qrHintEl.classList.contains('hidden')).toBe(false);
            expect(qrStatusEl.textContent).toContain('Waiting');

            cancelBtn.click();
            await Promise.resolve();
        });

        it('requires 5 taps within the 3s window and resets if the window expires', async () => {
            jest.useFakeTimers();
            buildDom();
            const apiFetchMock = jest.fn().mockResolvedValue({ token: 'b'.repeat(48), action: 'disable' });

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => true,
                apiFetchFn: apiFetchMock,
                qrCodeFactory: () => ({ svg: () => '<svg></svg>' })
            });

            for (let i = 0; i < 4; i++) {
                logoEl.click();
            }
            expect(dialogEl.hasAttribute('open')).toBe(false);

            jest.advanceTimersByTime(3100);
            logoEl.click();
            expect(dialogEl.hasAttribute('open')).toBe(false);

            for (let i = 0; i < 4; i++) {
                logoEl.click();
            }
            expect(dialogEl.hasAttribute('open')).toBe(true);
            expect(titleEl.textContent).toBe('Exit Kiosk Mode');

            cancelBtn.click();
            await Promise.resolve();
        });

        it('polls and enables kiosk mode + logs out when phone approves an enable QR token', async () => {
            jest.useFakeTimers();
            buildDom();
            const token = 'c'.repeat(48);
            const onEnableSuccess = jest.fn();
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ token, action: 'enable' }) // create
                .mockResolvedValueOnce({ status: 'pending' })       // poll 1
                .mockResolvedValueOnce({ status: 'approved', action: 'enable' }) // poll 2
                .mockResolvedValueOnce({ message: 'Logged out' });  // logout

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => false,
                apiFetchFn: apiFetchMock,
                onEnableSuccess,
                qrCodeFactory: () => ({ svg: () => '<svg></svg>' }),
                pollIntervalMs: 1000,
                locationHref: 'http://192.168.1.50/index.php?page=displayboard'
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            await Promise.resolve();
            await Promise.resolve();

            // Poll 1: pending
            await jest.advanceTimersByTimeAsync(1000);
            expect(onEnableSuccess).not.toHaveBeenCalled();

            // Poll 2: approved -> set localStorage + logout + callback
            await jest.advanceTimersByTimeAsync(1000);

            expect(isLocalStorageKioskEnabled()).toBe(true);
            expect(apiFetchMock).toHaveBeenCalledWith('api/auth.php?action=logout', 'POST');
            expect(dialogEl.hasAttribute('open')).toBe(false);
            expect(onEnableSuccess).toHaveBeenCalledTimes(1);
        });

        it('polls and exits kiosk mode when phone approves a disable QR token', async () => {
            jest.useFakeTimers();
            buildDom();
            setLocalStorageKiosk(true);
            const token = 'd'.repeat(48);
            const onExitSuccess = jest.fn();
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ token, action: 'disable' })
                .mockResolvedValueOnce({ status: 'approved', action: 'disable' });

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => true,
                apiFetchFn: apiFetchMock,
                onExitSuccess,
                qrCodeFactory: () => ({ svg: () => '<svg></svg>' }),
                pollIntervalMs: 1000
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            await Promise.resolve();
            await Promise.resolve();

            await jest.advanceTimersByTimeAsync(1000);

            expect(isLocalStorageKioskEnabled()).toBe(false);
            expect(dialogEl.hasAttribute('open')).toBe(false);
            expect(onExitSuccess).toHaveBeenCalledTimes(1);
        });

        it('shows refresh button when token expires and cancels active token on Close', async () => {
            jest.useFakeTimers();
            buildDom();
            const token1 = 'e'.repeat(48);
            const token2 = 'f'.repeat(48);
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ token: token1, action: 'enable' })
                .mockResolvedValueOnce({ status: 'expired' })
                .mockResolvedValueOnce({ token: token2, action: 'enable' })
                .mockResolvedValueOnce({ cancelled: true });

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => false,
                apiFetchFn: apiFetchMock,
                qrCodeFactory: () => ({ svg: () => '<svg></svg>' }),
                pollIntervalMs: 1000
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            await Promise.resolve();
            await Promise.resolve();

            await jest.advanceTimersByTimeAsync(1000);
            expect(qrStatusEl.textContent).toContain('expired');
            expect(refreshQrBtn.classList.contains('hidden')).toBe(false);

            refreshQrBtn.click();
            await Promise.resolve();
            await Promise.resolve();
            expect(apiFetchMock).toHaveBeenCalledWith('api/kiosk_pairing.php?action=create', 'POST', { mode: 'enable' });

            cancelBtn.click();
            await Promise.resolve();
            expect(dialogEl.hasAttribute('open')).toBe(false);
            expect(apiFetchMock).toHaveBeenCalledWith('api/kiosk_pairing.php?action=cancel', 'POST', { token: token2 });
        });

        it('displays error and preserves localStorage kiosk state when manual login fails', async () => {
            buildDom();
            setLocalStorageKiosk(true);
            const onExitSuccess = jest.fn();
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ token: '1'.repeat(48), action: 'disable' })
                .mockRejectedValueOnce(new Error('Invalid credentials'));

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => true,
                apiFetchFn: apiFetchMock,
                onExitSuccess,
                qrCodeFactory: () => ({ svg: () => '<svg></svg>' }),
                pollIntervalMs: 60000
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            await flushPromises();
            expect(dialogEl.hasAttribute('open')).toBe(true);

            usernameInput.value = 'staff_user';
            passwordInput.value = 'wrong';
            formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await flushPromises();

            expect(errorEl.textContent).toBe('Invalid credentials');
            expect(isLocalStorageKioskEnabled()).toBe(true);
            expect(onExitSuccess).not.toHaveBeenCalled();
            expect(submitBtn.disabled).toBe(false);

            cancelBtn.click();
        });

        it('logs out immediately and denies manual toggle if authenticated user lacks set_kiosk permission', async () => {
            buildDom();
            setLocalStorageKiosk(true);
            const onExitSuccess = jest.fn();
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ token: '2'.repeat(48), action: 'disable' }) // create QR
                .mockResolvedValueOnce({ message: 'Logged in' })                    // login
                .mockResolvedValueOnce({ logged_in: true, permissions: ['edit_duties'] }) // status
                .mockResolvedValueOnce({ message: 'Logged out' });                  // logout

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => true,
                apiFetchFn: apiFetchMock,
                onExitSuccess,
                qrCodeFactory: () => ({ svg: () => '<svg></svg>' }),
                pollIntervalMs: 60000
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            await flushPromises();
            usernameInput.value = 'nco_user';
            passwordInput.value = 'password';
            formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await flushPromises();

            expect(apiFetchMock).toHaveBeenCalledWith('api/auth.php?action=logout', 'POST');
            expect(errorEl.textContent).toContain('permission');
            expect(isLocalStorageKioskEnabled()).toBe(true);
            expect(dialogEl.hasAttribute('open')).toBe(true);
            expect(onExitSuccess).not.toHaveBeenCalled();

            cancelBtn.click();
        });

        it('clears localStorage, closes dialog, and triggers onExitSuccess when manual login has set_kiosk', async () => {
            buildDom();
            setLocalStorageKiosk(true);
            const onExitSuccess = jest.fn();
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ token: '3'.repeat(48), action: 'disable' })
                .mockResolvedValueOnce({ message: 'Logged in' })
                .mockResolvedValueOnce({ logged_in: true, permissions: ['view_displayboard', 'set_kiosk'] });

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => true,
                apiFetchFn: apiFetchMock,
                onExitSuccess,
                qrCodeFactory: () => ({ svg: () => '<svg></svg>' }),
                pollIntervalMs: 60000
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            await flushPromises();
            usernameInput.value = 'staff_user';
            passwordInput.value = 'password';
            formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await flushPromises();

            expect(isLocalStorageKioskEnabled()).toBe(false);
            expect(dialogEl.hasAttribute('open')).toBe(false);
            expect(onExitSuccess).toHaveBeenCalledTimes(1);
            expect(manualDetailsEl).toBeTruthy();
        });

        it('sets localStorage, logs out, closes dialog, and triggers onEnableSuccess when manual enable login has set_kiosk', async () => {
            buildDom();
            setLocalStorageKiosk(false);
            const onEnableSuccess = jest.fn();
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ token: '4'.repeat(48), action: 'enable' })
                .mockResolvedValueOnce({ message: 'Logged in' })
                .mockResolvedValueOnce({ logged_in: true, permissions: ['view_displayboard', 'set_kiosk'] })
                .mockResolvedValueOnce({ message: 'Logged out' });

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => false,
                apiFetchFn: apiFetchMock,
                onEnableSuccess,
                qrCodeFactory: () => ({ svg: () => '<svg></svg>' }),
                pollIntervalMs: 60000
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            await flushPromises();
            expect(titleEl.textContent).toBe('Enable Kiosk Mode');
            expect(submitBtn.textContent).toBe('Enable Kiosk Mode');

            usernameInput.value = 'staff_user';
            passwordInput.value = 'password';
            formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await flushPromises();

            expect(isLocalStorageKioskEnabled()).toBe(true);
            expect(apiFetchMock).toHaveBeenCalledWith('api/auth.php?action=logout', 'POST');
            expect(dialogEl.hasAttribute('open')).toBe(false);
            expect(onEnableSuccess).toHaveBeenCalledTimes(1);
        });

        it('reloads page via Refresh Page button without auth, cancels active QR token, and preserves kiosk state', async () => {
            buildDom();
            setLocalStorageKiosk(true);
            const onReloadPage = jest.fn();
            const token = '5'.repeat(48);
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ token, action: 'disable' })
                .mockResolvedValueOnce({ message: 'Cancelled' });

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => true,
                apiFetchFn: apiFetchMock,
                onReloadPage,
                qrCodeFactory: () => ({ svg: () => '<svg></svg>' }),
                pollIntervalMs: 60000
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            await flushPromises();
            expect(dialogEl.hasAttribute('open')).toBe(true);

            reloadPageBtn.click();
            await flushPromises();

            expect(apiFetchMock).toHaveBeenCalledWith('api/kiosk_pairing.php?action=cancel', 'POST', { token });
            expect(dialogEl.hasAttribute('open')).toBe(false);
            expect(isLocalStorageKioskEnabled()).toBe(true);
            expect(onReloadPage).toHaveBeenCalledTimes(1);
        });
    });
});
