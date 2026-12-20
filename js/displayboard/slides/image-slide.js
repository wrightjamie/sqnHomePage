// js/displayboard/slides/image-slide.js
import { GalleryModal } from '../../components/GalleryModal.js';
import { escapeHtml, sanitizeUrl } from '../../utils/sanitize.js';

/**
 * Renders an image-type slide with focus-point art direction and optional description banner.
 *
 * @param {Object} slide Slide record.
 * @param {Object} data Parsed slide JSON content.
 * @param {string} titleHtml Pre-rendered slide title HTML.
 * @param {{ editMode?: boolean }} [options]
 * @returns {string} Slide inner HTML.
 */
export function renderImageSlide(slide, data, titleHtml, { editMode = false } = {}) {
    let descriptionHtml = '';
    if (data.description || editMode) {
        const innerDesc = data.description ? escapeHtml(data.description) : (editMode ? 'Click to add a description...' : '');
        if (innerDesc) {
            if (editMode) {
                descriptionHtml = `<div class="editable-container slide-description-banner editable-desc" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="description">
                    ${innerDesc}
                    <span class="material-symbols-outlined edit-marker">edit</span>
                </div>`;
            } else {
                descriptionHtml = `<div class="slide-description-banner">
                    ${innerDesc}
                </div>`;
            }
        }
    }

    const safeImageUrl = sanitizeUrl(data.imageUrl);
    const focusX = Number(data.focusX ?? 50);
    const focusY = Number(data.focusY ?? 50);
    const imgHtml = `
        <div class="slide-image-container">
            <div class="slide-image-frame">
                <img data-slide-src="${escapeHtml(safeImageUrl)}" data-focus-x="${focusX}" data-focus-y="${focusY}" alt="${escapeHtml(data.title || 'Slide Image')}" decoding="async" style="object-position: ${focusX}% ${focusY}%; --focus-x: ${focusX}%; --focus-y: ${focusY}%;">
            </div>
            ${descriptionHtml}
        </div>`;

    const imageActionHtml = editMode
        ? `<div class="editable-container editable-image-action flex-center" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="image">
                ${imgHtml}
                <span class="material-symbols-outlined edit-marker">image</span>
           </div>`
        : `<div class="image-action-container">${imgHtml}</div>`;

    return `
        <div class="slide-content slide-content-image">
            ${titleHtml}
            ${imageActionHtml}
        </div>`;
}

/**
 * Opens the shared GalleryModal for choosing or focusing an image on an image slide.
 *
 * @param {Object} deps
 * @param {number|string} deps.slideId Target slide ID.
 * @param {() => Array<Object>} deps.getSlides Returns active slides.
 * @param {(id: number|string, type: string, data: Object) => Promise<void>} deps.updateSlide Persists slide updates.
 */
export async function openGalleryForImageSlide({ slideId, getSlides, updateSlide }) {
    await GalleryModal.open({
        acceptButtonText: 'Accept Image',
        directSelectOnImageClick: true,
        showFocusButton: true,
        onSelect: async (img) => {
            const slide = getSlides().find((s) => s.id == slideId);
            if (!slide) return;
            const data = JSON.parse(slide.content);
            data.imageUrl = img.url;
            data.focusX = img.focus_x ?? 50;
            data.focusY = img.focus_y ?? 50;
            await updateSlide(slide.id, slide.type, data);
        }
    });
}
