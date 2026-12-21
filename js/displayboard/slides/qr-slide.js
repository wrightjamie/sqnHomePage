// js/displayboard/slides/qr-slide.js
import { escapeHtml } from '../../utils/sanitize.js';

/**
 * Renders a QR code slide generating an inline SVG QR graphic via global QRCode.
 *
 * @param {Object} slide Slide record.
 * @param {Object} data Parsed slide JSON content.
 * @param {string} titleHtml Pre-rendered slide title HTML.
 * @param {{ editMode?: boolean }} [options]
 * @returns {string} Slide inner HTML.
 */
export function renderQRSlide(slide, data, titleHtml, { editMode = false } = {}) {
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

    const qrData = data.qrData || window.location.href;
    let qrSvg = '';
    try {
        const qr = new QRCode({
            content: qrData,
            padding: 2,
            width: 320,
            height: 320,
            color: 'var(--qr-fg)',
            background: 'var(--qr-bg)',
            ecl: 'M',
            join: true
        });
        qrSvg = qr.svg({ container: 'svg-viewbox' });
    } catch (e) {
        console.error('QR Code Error:', e);
        qrSvg = '<div class="slide-placeholder">[Invalid QR Code Data]</div>';
    }

    const qrHtml = `
        <div class="slide-qr-container flex-col align-center">
            <div class="qr-svg-wrapper flex-center">
                ${qrSvg}
            </div>
            ${descriptionHtml}
        </div>`;

    const qrActionHtml = editMode
        ? `<div class="editable-container editable-image-action flex-center" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="qrData">
                ${qrHtml}
                <span class="material-symbols-outlined edit-marker">qr_code</span>
           </div>`
        : `<div class="image-action-container flex-center">${qrHtml}</div>`;

    return `
        <div class="slide-content slide-content-qr flex-col align-center text-center">
            ${titleHtml}
            ${qrActionHtml}
        </div>`;
}
