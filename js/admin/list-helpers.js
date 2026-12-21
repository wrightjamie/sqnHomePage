// js/admin/list-helpers.js
import { setupDragAndDrop } from '../utils/dragDrop.js';

/**
 * Shared timeout constant for button confirmation reset states in admin panels.
 */
export const ADMIN_CONFIG = {
    BUTTON_RESET_TIMEOUT_MS: 2000
};

/**
 * Converts an rgb(r, g, b) string into a #rrggbb hex string (passing through existing hex values).
 *
 * @param {string} rgb CSS color string.
 * @returns {string} Hex color string.
 */
export function rgbToHex(rgb) {
    const match = String(rgb || '').match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
    if (!match) return rgb;
    return '#' + match.slice(1).map((n) => parseInt(n, 10).toString(16).padStart(2, '0')).join('');
}

/**
 * Binds an invisible native color picker overlaying a swatch element.
 *
 * @param {HTMLElement} el Row root element.
 * @param {string} selector Selector for the swatch box.
 * @param {(newHex: string) => void} onSave Callback invoked on color change.
 */
export function editableColorBinding(el, selector, onSave) {
    const colorBox = el.querySelector(selector);
    if (!colorBox) return;

    colorBox.style.cursor = 'pointer';
    colorBox.title = 'Click to edit color';
    colorBox.innerHTML = '';

    const input = document.createElement('input');
    input.type = 'color';
    input.value = rgbToHex(colorBox.style.backgroundColor);
    input.setAttribute('list', 'brand-colors');

    input.style.position = 'absolute';
    input.style.top = '0';
    input.style.left = '0';
    input.style.opacity = '0';
    input.style.width = '100%';
    input.style.height = '100%';
    input.style.border = 'none';
    input.style.padding = '0';
    input.style.margin = '0';
    input.style.cursor = 'pointer';

    input.addEventListener('input', () => {
        colorBox.style.backgroundColor = input.value;
    });
    input.addEventListener('change', () => {
        onSave(input.value);
    });

    colorBox.appendChild(input);
}

/**
 * Renders a drag-and-drop reorderable list with optional remove buttons.
 *
 * @param {string} containerId Target container DOM ID.
 * @param {Array<any>} items Items to render.
 * @param {Object} config Renderer callbacks and options.
 */
export function renderList(containerId, items, config) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '';
    if (!items) return;

    items.forEach((item, i) => {
        const div = document.createElement('div');
        div.className = 'set-item reorder-item';
        div.draggable = true;
        div.dataset.id = i;

        let html = `<div class="flex-row align-center flex-1 gap-sm">
                    <span class="material-symbols-outlined drag-handle" title="Drag to reorder">drag_indicator</span>`;
        html += config.renderInner(item, i);
        html += `</div>`;

        if (!config.hideRemove) {
            html += `<button type="button" class="btn btn-remove btn-remove-item" data-index="${i}" title="Remove" aria-label="Remove"><span class="material-symbols-outlined">delete</span></button>`;
        }

        div.innerHTML = html;

        if (config.bindEvents) config.bindEvents(div, item, i);
        if (!config.hideRemove) {
            div.querySelector('.btn-remove').addEventListener('click', () => config.onRemove(i));
        }

        container.appendChild(div);
    });

    setupDragAndDrop(container, (newOrder) => {
        config.onReorder(newOrder.map((oldIdx) => items[oldIdx]));
    });
}
