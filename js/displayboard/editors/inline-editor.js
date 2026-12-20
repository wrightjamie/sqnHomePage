// js/displayboard/editors/inline-editor.js
import { escapeHtml } from '../../utils/sanitize.js';

/**
 * Creates the inline field editor controller for slide titles, descriptions, QR data, and Quill bodies.
 *
 * @param {Object} deps
 * @param {() => Array<Object>} deps.getSlides Returns active slide list.
 * @param {(id: number|string, type: string, data: Object) => Promise<void>} deps.updateSlide Persists slide updates.
 * @param {() => void} deps.renderAllSlides Re-renders the slideshow DOM.
 * @param {(slideId: number|string) => Promise<void>} deps.openGalleryForSlide Opens gallery picker when editing image field.
 */
export function createInlineEditor({ getSlides, updateSlide, renderAllSlides, openGalleryForSlide }) {
    let currentlyEditing = null;

    function isEditing() {
        return currentlyEditing !== null;
    }

    function startEdit(container, slideId, field) {
        if (currentlyEditing) return;

        if (field === 'image') {
            openGalleryForSlide(slideId);
            return;
        }

        const slides = getSlides();
        const slide = slides.find((s) => s.id == slideId);
        if (!slide) return;

        currentlyEditing = { id: slideId, field };
        const data = JSON.parse(slide.content);
        const value = data[field] || '';

        let inputHtml = '';
        if (field === 'title' || field === 'qrData') {
            inputHtml = `<input type="text" id="inline-edit-input" class="inline-edit-text" value="${escapeHtml(value)}" autofocus>`;
        } else if (field === 'description') {
            inputHtml = `<textarea id="inline-edit-input" class="inline-edit-textarea" autofocus>${escapeHtml(value)}</textarea>`;
        } else {
            inputHtml = `<div id="inline-edit-editor" class="inline-edit-div">${value}</div>`;
        }

        container.innerHTML = `
            <div class="inline-edit-wrapper">
                ${inputHtml}
                <div class="flex-row gap-sm mt-sm">
                    <button class="btn-primary" data-action="saveEdit">Save</button>
                    <button class="btn-secondary" data-action="cancelEdit">Cancel</button>
                </div>
            </div>
        `;
        container.onclick = null;

        if (field === 'title' || field === 'qrData') {
            const inlineInput = document.getElementById('inline-edit-input');
            if (inlineInput) {
                inlineInput.addEventListener('keydown', (ev) => {
                    if (ev.key === 'Enter') saveEdit(ev);
                });
            }
        }

        if (field === 'body') {
            window.inlineQuill = new Quill('#inline-edit-editor', {
                theme: 'snow',
                modules: {
                    toolbar: [
                        ['bold', 'italic'],
                        [{ header: 1 }, { header: 2 }],
                        [{ list: 'bullet' }]
                    ]
                }
            });
            window.inlineQuill.focus();
        } else {
            window.inlineQuill = null;
        }
    }

    async function saveEdit(e) {
        if (!currentlyEditing) return;
        e.stopPropagation();

        let newValue;
        if (currentlyEditing.field === 'body') {
            newValue = window.inlineQuill ? window.inlineQuill.root.innerHTML : '';
        } else {
            newValue = document.getElementById('inline-edit-input')?.value ?? '';
        }

        const slide = getSlides().find((s) => s.id == currentlyEditing.id);
        if (!slide) {
            currentlyEditing = null;
            return;
        }
        const data = JSON.parse(slide.content);
        data[currentlyEditing.field] = newValue;

        await updateSlide(slide.id, slide.type, data);
        currentlyEditing = null;
    }

    function cancelEdit(e) {
        e.stopPropagation();
        currentlyEditing = null;
        renderAllSlides();
    }

    return {
        isEditing,
        startEdit,
        saveEdit,
        cancelEdit
    };
}
