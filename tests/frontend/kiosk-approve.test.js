import { initKioskApprovePage } from '../../js/kiosk-approve.js';

describe('Phone Kiosk Approval Page (js/kiosk-approve.js)', () => {
    const buildApproveDom = () => {
        document.body.innerHTML = `
            <main class="kiosk-approve-card">
                <div id="kiosk-approve-loading"></div>
                <section id="kiosk-approve-error-panel" class="hidden">
                    <p id="kiosk-approve-error-msg"></p>
                </section>
                <section id="kiosk-approve-login-panel" class="hidden">
                    <p id="kiosk-approve-login-subtitle"></p>
                    <form id="kiosk-approve-login-form">
                        <input type="text" id="kiosk-approve-username">
                        <input type="password" id="kiosk-approve-password">
                        <p id="kiosk-approve-login-error"></p>
                        <button type="submit" id="btn-kiosk-approve-login">Sign In</button>
                    </form>
                </section>
                <section id="kiosk-approve-denied-panel" class="hidden">
                    <p id="kiosk-approve-denied-msg"></p>
                    <button type="button" id="btn-kiosk-approve-switch-account">Switch Account</button>
                </section>
                <section id="kiosk-approve-confirm-panel" class="hidden">
                    <h1 id="kiosk-approve-title"></h1>
                    <p id="kiosk-approve-desc"></p>
                    <p id="kiosk-approve-confirm-error"></p>
                    <button type="button" id="btn-kiosk-approve-confirm">Approve</button>
                    <button type="button" id="btn-kiosk-approve-cancel">Cancel</button>
                </section>
                <section id="kiosk-approve-done-panel" class="hidden">
                    <h1 id="kiosk-approve-done-title"></h1>
                    <p id="kiosk-approve-done-msg"></p>
                </section>
            </main>
        `;
    };

    const isVisible = (id) => !document.getElementById(id).classList.contains('hidden');
    const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

    beforeEach(() => {
        buildApproveDom();
    });

    it('shows error panel without calling API when token query parameter is missing', async () => {
        const apiFetchMock = jest.fn();

        await initKioskApprovePage({
            apiFetchFn: apiFetchMock,
            search: '?page=kiosk_approve'
        });

        expect(apiFetchMock).not.toHaveBeenCalled();
        expect(isVisible('kiosk-approve-error-panel')).toBe(true);
        expect(document.getElementById('kiosk-approve-error-msg').textContent).toContain('No pairing token');
    });

    it.each([
        ['expired', 'expired'],
        ['consumed', 'already been used'],
        ['cancelled', 'cancelled'],
        ['invalid', 'invalid or no longer active']
    ])('shows appropriate error message for non-pending token status "%s"', async (status, expectedText) => {
        const token = 'a'.repeat(48);
        const apiFetchMock = jest.fn()
            .mockResolvedValueOnce({ status })
            .mockResolvedValueOnce({ logged_in: true, permissions: ['set_kiosk'] });

        await initKioskApprovePage({
            apiFetchFn: apiFetchMock,
            search: `?page=kiosk_approve&token=${token}`
        });

        expect(isVisible('kiosk-approve-error-panel')).toBe(true);
        expect(document.getElementById('kiosk-approve-error-msg').textContent.toLowerCase()).toContain(expectedText);
    });

    it('prompts unauthenticated phone to sign in and transitions to Enable Kiosk Mode confirmation', async () => {
        const token = 'b'.repeat(48);
        const apiFetchMock = jest.fn()
            .mockResolvedValueOnce({ status: 'pending', action: 'enable' }) // inspect
            .mockResolvedValueOnce({ logged_in: false, permissions: [] })     // initial auth status
            .mockResolvedValueOnce({ message: 'Logged in' })                  // POST login
            .mockResolvedValueOnce({ logged_in: true, permissions: ['set_kiosk'] }); // re-checked status

        await initKioskApprovePage({
            apiFetchFn: apiFetchMock,
            search: `?page=kiosk_approve&token=${token}`
        });

        expect(isVisible('kiosk-approve-login-panel')).toBe(true);
        expect(document.getElementById('kiosk-approve-login-subtitle').textContent).toContain('enable Kiosk Mode');

        document.getElementById('kiosk-approve-username').value = 'staff_user';
        document.getElementById('kiosk-approve-password').value = 'secret';
        document.getElementById('kiosk-approve-login-form').dispatchEvent(
            new Event('submit', { bubbles: true, cancelable: true })
        );
        await flushPromises();

        expect(apiFetchMock).toHaveBeenCalledWith('api/auth.php?action=login', 'POST', {
            username: 'staff_user',
            password: 'secret'
        });
        expect(isVisible('kiosk-approve-confirm-panel')).toBe(true);
        expect(document.getElementById('kiosk-approve-title').textContent).toBe('Enable Kiosk Mode');
        expect(document.getElementById('btn-kiosk-approve-confirm').textContent).toBe('Approve & Enable Kiosk Mode');
    });

    it('shows denied panel when account lacks set_kiosk and allows switching accounts', async () => {
        const token = 'c'.repeat(48);
        const apiFetchMock = jest.fn()
            .mockResolvedValueOnce({ status: 'pending', action: 'disable' })
            .mockResolvedValueOnce({ logged_in: true, display_name: 'Sgt Jones', permissions: ['edit_duties'] })
            .mockResolvedValueOnce({ message: 'Logged out' });

        await initKioskApprovePage({
            apiFetchFn: apiFetchMock,
            search: `?page=kiosk_approve&token=${token}`
        });

        expect(isVisible('kiosk-approve-denied-panel')).toBe(true);
        expect(document.getElementById('kiosk-approve-denied-msg').textContent).toContain('Sgt Jones');

        document.getElementById('btn-kiosk-approve-switch-account').click();
        await flushPromises();

        expect(apiFetchMock).toHaveBeenCalledWith('api/auth.php?action=logout', 'POST');
        expect(isVisible('kiosk-approve-login-panel')).toBe(true);
    });

    it('approves an enable token and renders Kiosk Mode Enabled completion state', async () => {
        const token = 'd'.repeat(48);
        const apiFetchMock = jest.fn()
            .mockResolvedValueOnce({ status: 'pending', action: 'enable' })
            .mockResolvedValueOnce({ logged_in: true, permissions: ['set_kiosk'] })
            .mockResolvedValueOnce({ approved: true, action: 'enable' });

        await initKioskApprovePage({
            apiFetchFn: apiFetchMock,
            search: `?page=kiosk_approve&token=${token}`
        });

        expect(isVisible('kiosk-approve-confirm-panel')).toBe(true);
        document.getElementById('btn-kiosk-approve-confirm').click();
        await flushPromises();

        expect(apiFetchMock).toHaveBeenCalledWith('api/kiosk_pairing.php?action=approve', 'POST', { token });
        expect(isVisible('kiosk-approve-done-panel')).toBe(true);
        expect(document.getElementById('kiosk-approve-done-title').textContent).toBe('Kiosk Mode Enabled');
    });

    it('approves a disable token and renders Kiosk Mode Disabled completion state', async () => {
        const token = 'e'.repeat(48);
        const apiFetchMock = jest.fn()
            .mockResolvedValueOnce({ status: 'pending', action: 'disable' })
            .mockResolvedValueOnce({ logged_in: true, permissions: ['set_kiosk'] })
            .mockResolvedValueOnce({ approved: true, action: 'disable' });

        await initKioskApprovePage({
            apiFetchFn: apiFetchMock,
            search: `?page=kiosk_approve&token=${token}`
        });

        expect(isVisible('kiosk-approve-confirm-panel')).toBe(true);
        expect(document.getElementById('kiosk-approve-title').textContent).toBe('Exit Kiosk Mode');
        expect(document.getElementById('btn-kiosk-approve-confirm').textContent).toBe('Approve & Exit Kiosk Mode');

        document.getElementById('btn-kiosk-approve-confirm').click();
        await flushPromises();

        expect(apiFetchMock).toHaveBeenCalledWith('api/kiosk_pairing.php?action=approve', 'POST', { token });
        expect(isVisible('kiosk-approve-done-panel')).toBe(true);
        expect(document.getElementById('kiosk-approve-done-title').textContent).toBe('Kiosk Mode Disabled');
    });

    it('cancels the pairing request when Cancel is clicked', async () => {
        const token = 'f'.repeat(48);
        const apiFetchMock = jest.fn()
            .mockResolvedValueOnce({ status: 'pending', action: 'enable' })
            .mockResolvedValueOnce({ logged_in: true, permissions: ['set_kiosk'] })
            .mockResolvedValueOnce({ cancelled: true });

        await initKioskApprovePage({
            apiFetchFn: apiFetchMock,
            search: `?page=kiosk_approve&token=${token}`
        });

        document.getElementById('btn-kiosk-approve-cancel').click();
        await flushPromises();

        expect(apiFetchMock).toHaveBeenCalledWith('api/kiosk_pairing.php?action=cancel', 'POST', { token });
        expect(isVisible('kiosk-approve-done-panel')).toBe(true);
        expect(document.getElementById('kiosk-approve-done-title').textContent).toBe('Request Cancelled');
    });

    it('transitions to error panel if token expires before Approve is clicked', async () => {
        const token = '1'.repeat(48);
        const apiFetchMock = jest.fn()
            .mockResolvedValueOnce({ status: 'pending', action: 'enable' })
            .mockResolvedValueOnce({ logged_in: true, permissions: ['set_kiosk'] })
            .mockRejectedValueOnce(new Error('This QR pairing request has expired.'))
            .mockResolvedValueOnce({ status: 'expired' })
            .mockResolvedValueOnce({ logged_in: true, permissions: ['set_kiosk'] });

        await initKioskApprovePage({
            apiFetchFn: apiFetchMock,
            search: `?page=kiosk_approve&token=${token}`
        });

        document.getElementById('btn-kiosk-approve-confirm').click();
        await flushPromises();

        expect(isVisible('kiosk-approve-error-panel')).toBe(true);
        expect(document.getElementById('kiosk-approve-error-msg').textContent).toContain('expired');
    });
});
