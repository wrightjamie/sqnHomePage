import fs from 'fs';
import path from 'path';
import {
    KIOSK_STORAGE_KEY,
    KIOSK_STORAGE_VALUE,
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
    const js = fs.readFileSync(path.join(root, 'js/display-board.js'), 'utf8');
    const adminTemplate = fs.readFileSync(path.join(root, 'pages/admin.php'), 'utf8');
    const adminJs = fs.readFileSync(path.join(root, 'js/admin.js'), 'utf8');

    it('adds kiosk-mode body class and gates slideshow tabs in displayboard.php while keeping swoosh sidebar and controls menu', () => {
        expect(phpTemplate).toContain('$isKiosk = isKioskModeRequest();');
        expect(phpTemplate).toContain('class="kiosk-mode"');
        expect(phpTemplate).toContain('<header id="swoosh-sidebar">');
        expect(phpTemplate).toContain('<?php if (!$isKiosk): ?>');
        expect(phpTemplate).toContain("include 'components/menu.php'");
        expect(phpTemplate).toContain("include 'components/kiosk_guard.php'");
        expect(phpTemplate).toContain('id="kiosk-exit-dialog"');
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
        expect(kioskSection).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    });

    it('guards optional DOM elements and keeps programme date navigation enabled in display-board.js', () => {
        expect(js).toContain('isKioskMode');
        expect(js).toContain("document.getElementById('gallery-pagination')");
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

    describe('setupKioskExitGesture', () => {
        let logoEl;
        let dialogEl;
        let formEl;
        let usernameInput;
        let passwordInput;
        let errorEl;
        let submitBtn;

        const buildDom = () => {
            document.body.innerHTML = `
                <div id="logo-container"><img src="images/rafac-logo.svg" alt="RAF Air Cadets"></div>
                <dialog id="kiosk-exit-dialog">
                    <form id="kiosk-exit-form">
                        <input type="text" id="kiosk-exit-username">
                        <input type="password" id="kiosk-exit-password">
                        <p id="kiosk-exit-error"></p>
                        <button type="button" id="btn-cancel-kiosk-exit">Cancel</button>
                        <button type="submit" id="btn-confirm-kiosk-exit">Exit Kiosk Mode</button>
                    </form>
                </dialog>
            `;
            logoEl = document.getElementById('logo-container');
            dialogEl = document.getElementById('kiosk-exit-dialog');
            formEl = document.getElementById('kiosk-exit-form');
            usernameInput = document.getElementById('kiosk-exit-username');
            passwordInput = document.getElementById('kiosk-exit-password');
            errorEl = document.getElementById('kiosk-exit-error');
            submitBtn = document.getElementById('btn-confirm-kiosk-exit');
        };

        const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

        it('does not open exit dialog when kiosk mode is inactive', () => {
            buildDom();
            const apiFetchMock = jest.fn();

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => false,
                apiFetchFn: apiFetchMock
            });

            for (let i = 0; i < 6; i++) {
                logoEl.click();
            }

            expect(dialogEl.hasAttribute('open')).toBe(false);
        });

        it('requires 5 taps within the 3s window and resets if the window expires', () => {
            jest.useFakeTimers();
            buildDom();
            const apiFetchMock = jest.fn();

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => true,
                apiFetchFn: apiFetchMock
            });

            // 4 taps, then expire the 3000ms window
            for (let i = 0; i < 4; i++) {
                logoEl.click();
            }
            expect(dialogEl.hasAttribute('open')).toBe(false);

            jest.advanceTimersByTime(3100);
            logoEl.click(); // First tap of a new sequence
            expect(dialogEl.hasAttribute('open')).toBe(false);

            // 4 more taps completes the 5-tap sequence
            for (let i = 0; i < 4; i++) {
                logoEl.click();
            }
            expect(dialogEl.hasAttribute('open')).toBe(true);
        });

        it('displays error and preserves localStorage kiosk state when login fails', async () => {
            buildDom();
            setLocalStorageKiosk(true);
            const onExitSuccess = jest.fn();
            const apiFetchMock = jest.fn().mockRejectedValueOnce(new Error('Invalid credentials'));

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => true,
                apiFetchFn: apiFetchMock,
                onExitSuccess
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            expect(dialogEl.hasAttribute('open')).toBe(true);

            usernameInput.value = 'staff_user';
            passwordInput.value = 'wrong';
            formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await flushPromises();

            expect(errorEl.textContent).toBe('Invalid credentials');
            expect(isLocalStorageKioskEnabled()).toBe(true);
            expect(onExitSuccess).not.toHaveBeenCalled();
            expect(submitBtn.disabled).toBe(false);
        });

        it('logs out immediately and denies exit if authenticated user lacks set_kiosk permission', async () => {
            buildDom();
            setLocalStorageKiosk(true);
            const onExitSuccess = jest.fn();
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ message: 'Logged in' }) // login
                .mockResolvedValueOnce({ logged_in: true, permissions: ['edit_duties'] }) // status
                .mockResolvedValueOnce({ message: 'Logged out' }); // logout

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => true,
                apiFetchFn: apiFetchMock,
                onExitSuccess
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            usernameInput.value = 'nco_user';
            passwordInput.value = 'password';
            formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await flushPromises();

            expect(apiFetchMock).toHaveBeenNthCalledWith(3, 'api/auth.php?action=logout', 'POST');
            expect(errorEl.textContent).toContain('permission');
            expect(isLocalStorageKioskEnabled()).toBe(true);
            expect(dialogEl.hasAttribute('open')).toBe(true);
            expect(onExitSuccess).not.toHaveBeenCalled();
        });

        it('clears localStorage, closes dialog, and triggers onExitSuccess when user has set_kiosk', async () => {
            buildDom();
            setLocalStorageKiosk(true);
            const onExitSuccess = jest.fn();
            const apiFetchMock = jest.fn()
                .mockResolvedValueOnce({ message: 'Logged in' })
                .mockResolvedValueOnce({ logged_in: true, permissions: ['view_displayboard', 'set_kiosk'] });

            setupKioskExitGesture({
                logoEl,
                dialogEl,
                isKioskActiveFn: () => true,
                apiFetchFn: apiFetchMock,
                onExitSuccess
            });

            for (let i = 0; i < 5; i++) logoEl.click();
            usernameInput.value = 'staff_user';
            passwordInput.value = 'password';
            formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await flushPromises();

            expect(isLocalStorageKioskEnabled()).toBe(false);
            expect(dialogEl.hasAttribute('open')).toBe(false);
            expect(onExitSuccess).toHaveBeenCalledTimes(1);
        });
    });
});
