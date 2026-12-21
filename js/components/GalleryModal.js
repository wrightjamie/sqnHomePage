// js/components/GalleryModal.js
import { apiFetch } from '../api.js';
import { Pagination } from './Pagination.js';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize.js';
import { openModal, closeModal, isModalOpen, bindModalBackdropClose } from '../utils/modal.js';

/**
 * Shared reusable Image Gallery Picker driving #gallery-modal.
 * Replaces duplicated gallery implementations across displayboard, documents, and home pages.
 */
export const GalleryModal = {
    modal: null,
    grid: null,
    paginationEl: null,
    btnClose: null,
    btnUpload: null,
    pagination: null,
    imagesCache: [],
    currentOptions: null,
    currentPage: 1,
    bound: false,

    /**
     * Binds modal elements and static listeners once.
     */
    init() {
        this.modal = document.getElementById('gallery-modal');
        this.grid = document.getElementById('gallery-grid');
        this.paginationEl = document.getElementById('gallery-pagination');
        this.btnClose = document.getElementById('btn-close-gallery');
        this.btnUpload = document.getElementById('btn-upload-new');

        if (!this.modal || this.bound) return;
        this.bound = true;

        bindModalBackdropClose(this.modal, () => {
            this.currentOptions = null;
        });

        this.btnClose?.addEventListener('click', () => this.close());

        this.btnUpload?.addEventListener('click', () => {
            if (!window.ImageEditor) return;
            const opts = this.currentOptions || {};
            window.ImageEditor.openNew({
                buttonText: opts.acceptButtonText || 'Accept Image',
                onAccept: async (updatedImg) => {
                    if (typeof opts.onSelect === 'function') {
                        await opts.onSelect(updatedImg);
                    }
                    if (opts.refreshAfterUpload) {
                        await this.loadPage(1);
                    } else {
                        this.close();
                    }
                }
            });
        });

        if (this.paginationEl) {
            this.pagination = new Pagination('gallery-pagination', (page) => {
                this.loadPage(page);
            });
        }
    },

    /**
     * Opens the gallery picker dialog and loads the first page of images.
     *
     * @param {Object} options
     * @param {Function} options.onSelect Called with the selected/updated image object.
     * @param {string} [options.acceptButtonText='Accept Image'] Primary button label in ImageEditor.
     * @param {boolean} [options.directSelectOnImageClick=false] When true, clicking the thumbnail selects immediately (focus button opens ImageEditor).
     * @param {boolean} [options.showFocusButton=false] Show overlay focus-point edit button on each thumbnail.
     * @param {boolean} [options.closeOnSelect=true] Automatically close the gallery after invoking onSelect.
     * @param {boolean} [options.refreshAfterUpload=false] Reload page 1 after uploading a new image.
     * @returns {Promise<void>}
     */
    async open(options = {}) {
        this.init();
        if (!this.modal) return;
        this.currentOptions = {
            acceptButtonText: 'Accept Image',
            directSelectOnImageClick: false,
            showFocusButton: false,
            closeOnSelect: true,
            refreshAfterUpload: false,
            ...options
        };
        this.currentPage = 1;
        openModal(this.modal);
        await this.loadPage(1);
    },

    /**
     * Closes the gallery picker dialog and clears active callback options.
     */
    close() {
        this.init();
        closeModal(this.modal);
        this.currentOptions = null;
    },

    /**
     * Returns true when the gallery dialog is currently open.
     *
     * @returns {boolean}
     */
    isOpen() {
        this.init();
        return isModalOpen(this.modal);
    },

    /**
     * Fetches and renders a page of gallery images.
     *
     * @param {number} [page=1] 1-based page number.
     * @returns {Promise<void>}
     */
    async loadPage(page = 1) {
        this.init();
        if (!this.grid) return;
        this.currentPage = page;

        try {
            const data = await apiFetch(`api/images.php?action=list&page=${page}`);
            const images = Array.isArray(data?.images) ? data.images : [];
            this.imagesCache = images;
            const opts = this.currentOptions || {};

            this.grid.innerHTML = images.map((img, idx) => {
                const safeThumb = escapeHtml(sanitizeUrl(img.thumb_url || img.thumbnail_url || img.url));
                const safeTitle = escapeHtml(img.title || img.filename || '');
                const focusBtn = opts.showFocusButton
                    ? `<button type="button" class="focus-target-btn" data-gallery-focus-idx="${idx}" title="Set Focus Point">
                            <span class="material-symbols-outlined font-size-20">center_focus_strong</span>
                       </button>`
                    : '';
                return `
                    <div class="gallery-img-container position-relative gallery-item" data-gallery-idx="${idx}">
                        <img src="${safeThumb}" class="gallery-img-item" alt="${safeTitle}" title="${safeTitle}">
                        ${focusBtn}
                    </div>
                `;
            }).join('');

            this.grid.querySelectorAll('[data-gallery-idx]').forEach((item) => {
                item.addEventListener('click', (e) => {
                    if (e.target.closest('[data-gallery-focus-idx]')) return;
                    const idx = Number(item.getAttribute('data-gallery-idx'));
                    const img = this.imagesCache[idx];
                    if (!img) return;
                    this._handleItemClick(img);
                });
            });

            this.grid.querySelectorAll('[data-gallery-focus-idx]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const idx = Number(btn.getAttribute('data-gallery-focus-idx'));
                    const img = this.imagesCache[idx];
                    if (!img) return;
                    this._openEditor(img);
                });
            });

            if (this.pagination && data) {
                this.pagination.render(data.page, data.pages);
            }
        } catch (err) {
            console.error('Gallery load error', err);
        }
    },

    /**
     * Handles clicking a gallery thumbnail item.
     *
     * @param {Object} img Selected image record.
     */
    async _handleItemClick(img) {
        const opts = this.currentOptions || {};
        if (opts.directSelectOnImageClick || !window.ImageEditor) {
            await this._select(img);
            return;
        }
        this._openEditor(img);
    },

    /**
     * Opens the unified ImageEditor for the given gallery image.
     *
     * @param {Object} img Image record to edit.
     */
    _openEditor(img) {
        const opts = this.currentOptions || {};
        if (!window.ImageEditor) {
            this._select(img);
            return;
        }
        window.ImageEditor.edit(img, {
            buttonText: opts.acceptButtonText || 'Accept Image',
            onAccept: async (updatedImg) => {
                const index = this.imagesCache.findIndex((item) => item.id == updatedImg.id);
                if (index !== -1) {
                    this.imagesCache[index] = updatedImg;
                }
                await this._select(updatedImg);
            }
        });
    },

    /**
     * Invokes the caller's onSelect handler and closes the modal if configured.
     *
     * @param {Object} img Chosen image record.
     */
    async _select(img) {
        const opts = this.currentOptions || {};
        const onSelect = opts.onSelect;
        if (opts.closeOnSelect !== false) {
            this.close();
        }
        if (typeof onSelect === 'function') {
            await onSelect(img);
        }
    }
};
