// js/admin/media-admin.js
import { apiFetch } from '../api.js';
import { Toast } from '../components/Toast.js';
import { Pagination } from '../components/Pagination.js';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize.js';

/**
 * Initializes the Admin Media Library tab (paginated gallery, tag filter, metadata editor, upload, delete, regenerate thumbs).
 */
export function initMediaAdmin() {
    const adminGalleryGrid = document.getElementById('admin-gallery-grid');
    const btnRegenThumbs = document.getElementById('btn-regen-thumbs');

    const adminPagination = new Pagination('admin-gallery-pagination', (page) => {
        loadAdminGallery(page);
    });

    let currentAdminTagFilter = [];
    let allAvailableTags = [];

    async function loadAdminGallery(page) {
        if (!adminGalleryGrid) return;
        const searchInput = document.getElementById('admin-gallery-search')?.value || '';
        const tagFilter = currentAdminTagFilter.join(',');

        const params = new URLSearchParams({
            action: 'list',
            page: String(page),
            limit: '18',
            search: searchInput,
            tag: tagFilter
        });

        try {
            const data = await apiFetch(`api/images.php?${params.toString()}`);
            if (!data || !data.images) return;

            window.currentAdminImages = data.images;

            adminGalleryGrid.innerHTML = data.images.map((img) => `
                <div class="admin-gallery-item-container">
                    <img src="${escapeHtml(sanitizeUrl(img.thumb_url))}" class="admin-gallery-item" title="${escapeHtml(img.filename)}">
                    <button class="admin-edit-overlay-btn" data-action="openMetadata" data-id="${escapeHtml(img.id)}" title="Edit Metadata">
                        <span class="material-symbols-outlined">edit</span>
                    </button>
                    <button class="admin-delete-overlay" data-action="deleteImage" data-filename="${escapeHtml(img.filename)}" title="Delete Image">
                        <span class="material-symbols-outlined">delete</span>
                    </button>
                    ${img.tags && img.tags.length > 0 ? `<div class="admin-img-tags">${escapeHtml([...img.tags].sort().join(', '))}</div>` : ''}
                </div>
            `).join('');

            adminPagination.render(data.page, data.pages);
        } catch (e) {
            console.error('Failed to load admin gallery', e);
        }
    }

    function renderAdminTagFilter() {
        const filterContainer = document.getElementById('admin-gallery-tag-filter');
        if (!filterContainer) return;
        filterContainer.innerHTML = `
            <div class="filter-tag ${currentAdminTagFilter.length === 0 ? 'active' : ''}" data-action="setTagFilter" data-tag="">All Tags</div>
            ${allAvailableTags.map((t) => `<div class="filter-tag ${currentAdminTagFilter.includes(t) ? 'active' : ''}" data-action="setTagFilter" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</div>`).join('')}
        `;
    }

    async function loadTags() {
        try {
            const data = await apiFetch('api/images.php?action=get_tags');
            if (data && data.tags) {
                allAvailableTags = data.tags;
                renderAdminTagFilter();
            }
        } catch (e) {
            console.error('Failed to load tags', e);
        }
    }

    function setAdminTagFilter(tag) {
        if (tag === '') {
            currentAdminTagFilter = [];
        } else {
            const index = currentAdminTagFilter.indexOf(tag);
            if (index > -1) currentAdminTagFilter.splice(index, 1);
            else currentAdminTagFilter.push(tag);
        }
        renderAdminTagFilter();
        loadAdminGallery(1);
    }

    function openMetadataModal(id) {
        const img = (window.currentAdminImages || []).find((i) => i.id == id);
        if (!img || !window.ImageEditor) return;
        window.ImageEditor.edit(img, {
            onAccept: () => {
                loadAdminGallery(adminPagination.currentPage);
                loadTags();
            }
        });
    }

    async function deleteAdminImage(filename) {
        if (!confirm(`Are you sure you want to permanently delete ${filename}?`)) return;
        try {
            await apiFetch('api/images.php?action=delete', 'POST', { filename });
            Toast.show('Image deleted', 'success');
            loadAdminGallery(adminPagination.currentPage);
        } catch (e) {
            console.error('Failed to delete image', e);
        }
    }

    function openUploadModal() {
        if (window.ImageEditor) {
            window.ImageEditor.openNew({
                onAccept: () => {
                    loadAdminGallery(1);
                    loadTags();
                }
            });
        }
    }

    document.getElementById('btn-admin-gallery-search')?.addEventListener('click', () => loadAdminGallery(1));
    document.getElementById('admin-gallery-search')?.addEventListener('keyup', (e) => {
        if (e.key === 'Enter') loadAdminGallery(1);
    });

    document.getElementById('admin-gallery-tag-filter')?.addEventListener('click', (e) => {
        const target = e.target.closest('[data-action]');
        if (target && target.getAttribute('data-action') === 'setTagFilter') {
            setAdminTagFilter(target.getAttribute('data-tag'));
        }
    });

    adminGalleryGrid?.addEventListener('click', (e) => {
        const target = e.target.closest('[data-action]');
        if (!target) return;
        const action = target.getAttribute('data-action');
        if (action === 'openMetadata') {
            openMetadataModal(target.getAttribute('data-id'));
        } else if (action === 'deleteImage') {
            deleteAdminImage(target.getAttribute('data-filename'));
        }
    });

    btnRegenThumbs?.addEventListener('click', async () => {
        const originalText = btnRegenThumbs.innerHTML;
        btnRegenThumbs.innerHTML = '<span class="material-symbols-outlined loading-spinner">autorenew</span> Working...';
        btnRegenThumbs.disabled = true;

        try {
            const data = await apiFetch('api/images.php?action=regenerate_all', 'POST');
            const gdLoaded = data.gd_loaded !== undefined ? data.gd_loaded : (data.debug ? data.debug.gd_loaded : true);
            if (!gdLoaded) {
                Toast.show('Warning: The PHP GD library is STILL NOT loaded by the web server. Please ensure you edited the correct php.ini and fully restarted Apache in XAMPP.', 'error');
            } else {
                Toast.show(`Successfully generated ${data.count} new thumbnails!`, 'success');
            }
            loadAdminGallery(adminPagination.currentPage);
        } catch (e) {
            console.error('Error during regeneration', e);
        }

        btnRegenThumbs.innerHTML = originalText;
        btnRegenThumbs.disabled = false;
    });

    document.getElementById('btn-open-upload-modal')?.addEventListener('click', openUploadModal);
    document.getElementById('btn-open-gallery-upload-modal')?.addEventListener('click', openUploadModal);

    return { loadAdminGallery, loadTags };
}
