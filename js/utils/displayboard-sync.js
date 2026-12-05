// js/utils/displayboard-sync.js

/**
 * Formats a Date instance into a local calendar ISO date string (`YYYY-MM-DD`).
 *
 * @param {Date} [date=new Date()] - Date instance to format.
 * @returns {string} Local calendar ISO date string.
 */
export function formatLocalIsoDate(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/**
 * Parses an ISO date string (`YYYY-MM-DD`) in local calendar time without UTC day-shift.
 *
 * @param {string} isoStr - Candidate `YYYY-MM-DD` date string.
 * @returns {Date|null} Local Date at midnight, or null when invalid.
 */
export function parseLocalIsoDate(isoStr) {
    if (typeof isoStr !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoStr.trim());
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const parsed = new Date(year, month - 1, day);

    if (
        Number.isNaN(parsed.getTime())
        || parsed.getFullYear() !== year
        || parsed.getMonth() !== month - 1
        || parsed.getDate() !== day
    ) {
        return null;
    }

    return parsed;
}

/**
 * Formats an ISO date string (`YYYY-MM-DD`) into a human-readable heading in local calendar time.
 *
 * @param {string} isoStr - ISO date string (`YYYY-MM-DD`).
 * @param {string|string[]|undefined} [locale=undefined] - Optional locale parameter for `toLocaleDateString`.
 * @returns {string} Formatted date heading, or raw fallback string when unparseable.
 */
export function formatProgrammeDateHeading(isoStr, locale = undefined) {
    const parsed = parseLocalIsoDate(isoStr);
    if (!parsed) {
        return String(isoStr || 'Unknown');
    }
    return parsed.toLocaleDateString(locale, {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
}

/**
 * Normalizes a programme slide date mode, mapping legacy `'today'` and empty values to `'next'`.
 *
 * @param {string|null|undefined} mode - Saved slide mode string.
 * @returns {'next'|'following'|'specific'} Normalized slide date mode.
 */
export function normalizeProgrammeSlideMode(mode) {
    if (mode === 'specific') return 'specific';
    if (mode === 'following') return 'following';
    return 'next';
}
