import { GalleryModal } from '../../js/components/GalleryModal.js';

global.fetch = jest.fn();

describe('GalleryModal', () => {
    beforeEach(() => {
        global.fetch.mockClear();
        window.ImageEditor = undefined;
        GalleryModal.bound = false;
        GalleryModal.currentOptions = null;
        document.body.innerHTML = `
            <dialog id="gallery-modal" class="modal">
                <button id="btn-upload-new" type="button">Upload</button>
                <div id="gallery-grid"></div>
                <div id="gallery-pagination"></div>
                <button id="btn-close-gallery" type="button">Close</button>
            </dialog>
        `;
    });

    it('opens dialog, escapes untrusted metadata, and invokes onSelect on click', async () => {
        global.fetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                success: true,
                data: {
                    images: [
                        {
                            id: 7,
                            filename: 'pic.jpg',
                            title: '<img src=x onerror=alert(1)>',
                            url: 'uploads/pic.jpg',
                            thumb_url: 'uploads/thumb_pic.jpg',
                            focus_x: 40,
                            focus_y: 60
                        },
                        {
                            id: 8,
                            filename: 'bad.jpg',
                            title: 'Bad URL',
                            url: 'javascript:alert(2)',
                            thumb_url: 'javascript:alert(2)'
                        }
                    ],
                    page: 1,
                    pages: 1
                }
            })
        });

        const onSelect = jest.fn();
        await GalleryModal.open({ onSelect, directSelectOnImageClick: true, showFocusButton: true });

        expect(GalleryModal.isOpen()).toBe(true);
        const imgs = document.querySelectorAll('#gallery-grid img');
        expect(imgs).toHaveLength(2);
        expect(imgs[0].getAttribute('alt')).toBe('<img src=x onerror=alert(1)>');
        expect(imgs[0].getAttribute('title')).toBe('<img src=x onerror=alert(1)>');
        expect(imgs[0].getAttribute('src')).toBe('uploads/thumb_pic.jpg');
        expect(imgs[1].getAttribute('src')).toBe('');
        expect(document.querySelector('[data-gallery-focus-idx="0"]')).not.toBeNull();

        document.querySelector('[data-gallery-idx="0"]').click();
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0].id).toBe(7);
        expect(GalleryModal.isOpen()).toBe(false);
    });
});
