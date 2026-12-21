// js/utils/sanitize.js

/**
 * Escapes HTML special characters so untrusted strings render safely as text inside HTML templates.
 *
 * @param {*} value Input value to escape.
 * @returns {string} Escaped string.
 */
export function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Validates and sanitizes a URL for safe use in href/src/CSS url() contexts.
 * Allows http:, https:, mailto:, and safe relative paths (when allowRelative is true),
 * while blocking javascript:, data:, vbscript:, protocol-relative (//), and control chars.
 *
 * @param {*} url Candidate URL.
 * @param {Object} [options]
 * @param {boolean} [options.allowRelative=true] Whether relative paths without a scheme are allowed.
 * @returns {string} Sanitized URL string, or empty string if unsafe.
 */
export function sanitizeUrl(url, { allowRelative = true } = {}) {
    if (url === null || url === undefined) return '';
    const trimmed = String(url).trim();
    if (!trimmed) return '';

    // Reject ASCII control chars or backslashes
    if (/[\x00-\x1F\x7F\\]/.test(trimmed)) {
        return '';
    }

    // Reject protocol-relative URLs
    if (trimmed.startsWith('//')) {
        return '';
    }

    const lower = trimmed.toLowerCase();
    if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('mailto:')) {
        return trimmed;
    }

    // Reject any other explicit URI scheme (e.g. javascript:, data:, vbscript:)
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
        return '';
    }

    return allowRelative ? trimmed : '';
}

/**
 * Validates a CSS color token for safe interpolation into inline style attributes.
 * Allows hex colors, rgb()/rgba() functional notation, and CSS custom property references.
 *
 * @param {*} color Candidate CSS color value.
 * @returns {string} Trimmed safe color string, or empty string if unsafe.
 */
export function sanitizeCssColor(color) {
    if (color === null || color === undefined) return '';
    const trimmed = String(color).trim();
    if (!trimmed) return '';

    if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
        return trimmed;
    }
    if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(trimmed)) {
        return trimmed;
    }
    if (/^var\(\s*--[a-zA-Z0-9-]+\s*\)$/.test(trimmed)) {
        return trimmed;
    }
    return '';
}

