import { apiFetch } from '../../js/api.js';
import { Toast } from '../../js/components/Toast.js';

global.fetch = jest.fn();

describe('API Response Unwrapping Contract & Toast', () => {
    beforeEach(() => {
        global.fetch.mockClear();
        document.body.innerHTML = '';
        Toast.container = null;
        if (Toast.timeoutId) clearTimeout(Toast.timeoutId);
    });

    it('unwraps slide sets payload without requiring nested .success', async () => {
        global.fetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({ success: true, data: { sets: [{ id: 1, name: 'Main', is_active: 1 }] } })
        });

        const data = await apiFetch('api/slides.php?action=list_sets');
        expect(data.success).toBeUndefined();
        expect(data.sets).toHaveLength(1);
        expect(data.sets[0].name).toBe('Main');
    });

    it('unwraps image gallery, tags, delete, and regenerate_all payloads cleanly', async () => {
        global.fetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                success: true,
                data: { images: [{ id: 5, filename: 'a.jpg', thumb_url: 'uploads/thumb_a.jpg' }], page: 1, pages: 1, total: 1 }
            })
        });
        const gallery = await apiFetch('api/images.php?action=list&page=1');
        expect(gallery.images).toHaveLength(1);
        expect(gallery.page).toBe(1);

        global.fetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({ success: true, data: { tags: ['aircraft', 'camp'] } })
        });
        const tagsData = await apiFetch('api/images.php?action=get_tags');
        expect(tagsData.tags).toEqual(['aircraft', 'camp']);

        global.fetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({ success: true, data: { count: 3, gd_loaded: true } })
        });
        const regen = await apiFetch('api/images.php?action=regenerate_all', 'POST');
        expect(regen.count).toBe(3);
        expect(regen.gd_loaded).toBe(true);
    });

    it('Toast.show renders message into global toast container (not a constructor)', () => {
        expect(typeof Toast.show).toBe('function');
        Toast.show('Profile updated successfully!', 'success');

        const container = document.getElementById('global-toast-container');
        const msgEl = document.getElementById('global-toast-message');
        expect(container).not.toBeNull();
        expect(container.className).toContain('show');
        expect(container.className).toContain('success');
        expect(msgEl.textContent).toBe('Profile updated successfully!');
    });
});
