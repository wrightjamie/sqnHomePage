// js/displayboard/slides/text-slide.js

/**
 * Renders a text-type slide body.
 *
 * @param {Object} slide Slide record.
 * @param {Object} data Parsed slide JSON content.
 * @param {string} titleHtml Pre-rendered slide title HTML.
 * @param {{ editMode?: boolean }} [options]
 * @returns {string} Slide inner HTML.
 */
export function renderTextSlide(slide, data, titleHtml, { editMode = false } = {}) {
    let bodyHtml = `<div>${data.body || ''}</div>`;
    if (editMode) {
        bodyHtml = `
            <div class="editable-container" data-action="startEdit" data-id="${slide.id}" data-field="body">
                ${bodyHtml || '<div class="slide-placeholder">[No Content]</div>'}
                <span class="material-symbols-outlined edit-marker">edit</span>
            </div>`;
    }
    return `
        <div class="slide-content">
            ${titleHtml}
            ${bodyHtml}
        </div>`;
}
