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

/**
 * Creates a periodic and lifecycle-aware monitor that detects remote displayboard database
 * updates (`last_updated`) and midnight/server date rollovers, deferring refreshes while
 * editing, modal dialogs, or temporary date shifts are active.
 *
 * @param {Object} options
 * @param {Function} options.fetchUpdatesFn - Async function returning `{ last_updated, server_date }`.
 * @param {Function} [options.onContentUpdated] - Callback invoked when `last_updated` changes.
 * @param {Function} [options.onDayRolledOver] - Callback invoked when server or local date changes.
 * @param {Function} [options.onAssetVersionChanged] - Callback invoked when `asset_version` changes.
 * @param {Function} [options.shouldDeferFn] - Predicate returning true when refreshes should be deferred.
 * @param {number} [options.pollIntervalMs=60000] - Polling interval in milliseconds.
 * @param {Function} [options.getLocalDateFn] - Function returning current local `YYYY-MM-DD` date.
 * @param {Document|null} [options.doc=globalThis.document] - Document object for `visibilitychange`.
 * @param {Window|null} [options.win=globalThis.window] - Window object for `online`.
 * @returns {{ start: Function, stop: Function, checkNow: Function, recordBaseline: Function }} Monitor controller.
 */
export function createDisplayboardUpdateMonitor({
    fetchUpdatesFn,
    onContentUpdated = async () => {},
    onDayRolledOver = async () => {},
    onAssetVersionChanged = async () => {},
    shouldDeferFn = () => false,
    pollIntervalMs = 60000,
    getLocalDateFn = () => formatLocalIsoDate(new Date()),
    doc = typeof document !== 'undefined' ? document : null,
    win = typeof window !== 'undefined' ? window : null
} = {}) {
    let lastKnownUpdate = null;
    let lastKnownServerDate = null;
    let lastKnownLocalDate = typeof getLocalDateFn === 'function' ? getLocalDateFn() : null;
    let lastKnownAssetVersion = null;
    let intervalId = null;
    let inFlight = false;
    let visibilityHandler = null;
    let onlineHandler = null;

    /**
     * Records known server/local baseline values without triggering refresh callbacks.
     *
     * @param {Object} [baseline]
     * @param {number|string|null} [baseline.lastUpdated] - Known DB update timestamp.
     * @param {string|null} [baseline.serverDate] - Known server `YYYY-MM-DD` date.
     * @param {string|null} [baseline.localDate] - Optional override for local `YYYY-MM-DD` date.
     * @param {string|null} [baseline.assetVersion] - Known asset version hash.
     */
    function recordBaseline({ lastUpdated, serverDate, localDate, assetVersion } = {}) {
        if (lastUpdated !== undefined && lastUpdated !== null && Number.isFinite(Number(lastUpdated))) {
            lastKnownUpdate = Number(lastUpdated);
        }
        if (typeof serverDate === 'string' && serverDate !== '') {
            lastKnownServerDate = serverDate;
        }
        if (typeof localDate === 'string' && localDate !== '') {
            lastKnownLocalDate = localDate;
        } else if (typeof getLocalDateFn === 'function') {
            lastKnownLocalDate = getLocalDateFn();
        }
        if (typeof assetVersion === 'string' && assetVersion !== '') {
            lastKnownAssetVersion = assetVersion;
        }
    }

    /**
     * Checks the server status and current local date, invoking `onAssetVersionChanged`,
     * `onContentUpdated`, or `onDayRolledOver` when changes are detected and not deferred.
     *
     * @returns {Promise<Object>} Status result object describing what occurred.
     */
    async function checkNow() {
        if (inFlight) {
            return { skipped: true };
        }
        if (typeof shouldDeferFn === 'function' && shouldDeferFn()) {
            return { deferred: true };
        }

        inFlight = true;
        try {
            const status = typeof fetchUpdatesFn === 'function' ? await fetchUpdatesFn() : null;

            if (typeof shouldDeferFn === 'function' && shouldDeferFn()) {
                return { deferred: true };
            }

            const remoteAssetVersion = (status && typeof status.asset_version === 'string' && status.asset_version !== '')
                ? status.asset_version
                : null;
            const remoteUpdated = (
                status
                && status.last_updated !== undefined
                && status.last_updated !== null
                && Number.isFinite(Number(status.last_updated))
            ) ? Number(status.last_updated) : null;
            const remoteServerDate = (status && typeof status.server_date === 'string' && status.server_date !== '')
                ? status.server_date
                : null;
            const currentLocalDate = typeof getLocalDateFn === 'function' ? getLocalDateFn() : null;

            if (lastKnownAssetVersion !== null && remoteAssetVersion !== null && remoteAssetVersion !== lastKnownAssetVersion) {
                lastKnownAssetVersion = remoteAssetVersion;
                if (remoteUpdated !== null) lastKnownUpdate = remoteUpdated;
                if (remoteServerDate) lastKnownServerDate = remoteServerDate;
                if (currentLocalDate) lastKnownLocalDate = currentLocalDate;
                await onAssetVersionChanged(status);
                return { refreshed: 'page_reload' };
            }

            if (lastKnownAssetVersion === null && remoteAssetVersion !== null) {
                lastKnownAssetVersion = remoteAssetVersion;
            }

            if (lastKnownUpdate !== null && remoteUpdated !== null && remoteUpdated !== lastKnownUpdate) {
                lastKnownUpdate = remoteUpdated;
                if (remoteServerDate) lastKnownServerDate = remoteServerDate;
                if (currentLocalDate) lastKnownLocalDate = currentLocalDate;
                await onContentUpdated(status);
                return { refreshed: 'content' };
            }

            if (lastKnownUpdate === null && remoteUpdated !== null) {
                lastKnownUpdate = remoteUpdated;
            }

            const serverRolled = Boolean(lastKnownServerDate && remoteServerDate && remoteServerDate !== lastKnownServerDate);
            const localRolled = Boolean(lastKnownLocalDate && currentLocalDate && currentLocalDate !== lastKnownLocalDate);

            if (serverRolled || localRolled) {
                if (remoteServerDate) lastKnownServerDate = remoteServerDate;
                if (currentLocalDate) lastKnownLocalDate = currentLocalDate;
                await onDayRolledOver(status);
                return { refreshed: 'day_rollover' };
            }

            if (lastKnownServerDate === null && remoteServerDate) {
                lastKnownServerDate = remoteServerDate;
            }
            if (lastKnownLocalDate === null && currentLocalDate) {
                lastKnownLocalDate = currentLocalDate;
            }

            return { refreshed: null };
        } catch (_err) {
            return { error: true };
        } finally {
            inFlight = false;
        }
    }

    /**
     * Stops polling timer and detaches visibility/online listeners.
     */
    function stop() {
        if (intervalId !== null) {
            clearInterval(intervalId);
            intervalId = null;
        }
        if (visibilityHandler && doc && typeof doc.removeEventListener === 'function') {
            doc.removeEventListener('visibilitychange', visibilityHandler);
            visibilityHandler = null;
        }
        if (onlineHandler && win && typeof win.removeEventListener === 'function') {
            win.removeEventListener('online', onlineHandler);
            onlineHandler = null;
        }
    }

    /**
     * Starts periodic polling and attaches `visibilitychange` / `online` triggers.
     */
    function start() {
        stop();
        intervalId = setInterval(() => {
            checkNow();
        }, pollIntervalMs);

        if (doc && typeof doc.addEventListener === 'function') {
            visibilityHandler = () => {
                if (!doc.visibilityState || doc.visibilityState === 'visible') {
                    checkNow();
                }
            };
            doc.addEventListener('visibilitychange', visibilityHandler);
        }

        if (win && typeof win.addEventListener === 'function') {
            onlineHandler = () => {
                checkNow();
            };
            win.addEventListener('online', onlineHandler);
        }
    }

    return {
        start,
        stop,
        checkNow,
        recordBaseline
    };
}

/**
 * Expands and sorts programme night activity entries into display rows ordered by
 * `orderedClassifications`, placing `'All'` first and preserving legacy/unknown
 * classifications stably at the end.
 *
 * @param {Array<Object>} [activities=[]] - Raw `night.activities` array from programme JSON.
 * @param {Array<string>} [orderedClassifications=[]] - Configured classification order.
 * @returns {Array<{ classification: string, activity_type: string, name: string, instructor: string }>} Ordered display rows.
 */
export function buildOrderedProgrammeActivityRows(activities = [], orderedClassifications = []) {
    if (!Array.isArray(activities)) {
        return [];
    }

    const indexMap = new Map();
    if (Array.isArray(orderedClassifications)) {
        orderedClassifications.forEach((cls, idx) => {
            if (typeof cls === 'string' && cls !== '' && !indexMap.has(cls)) {
                indexMap.set(cls, idx);
            }
        });
    }

    const items = [];
    let seq = 0;

    activities.forEach((act) => {
        if (!act || (!act.name && !act.instructor)) {
            return;
        }
        const classes = Array.isArray(act.classifications) && act.classifications.length > 0
            ? act.classifications
            : ['All'];

        classes.forEach((cls) => {
            const classification = String(cls);
            items.push({
                classification,
                activity_type: act.activity_type || '',
                name: act.name || '',
                instructor: act.instructor || '',
                _seq: seq++
            });
        });
    });

    const rankFor = (item) => {
        if (indexMap.has(item.classification)) {
            return indexMap.get(item.classification);
        }
        if (item.classification === 'All') {
            return -1;
        }
        return indexMap.size + item._seq;
    };

    items.sort((a, b) => {
        const rankDiff = rankFor(a) - rankFor(b);
        return rankDiff !== 0 ? rankDiff : a._seq - b._seq;
    });

    return items.map(({ classification, activity_type, name, instructor }) => ({
        classification,
        activity_type,
        name,
        instructor
    }));
}

/**
 * Computes the set of slide indices whose image `src` should stay hydrated around `activeIndex`.
 *
 * @param {number} totalSlides - Total number of rendered slide elements.
 * @param {number} activeIndex - Currently visible slide index.
 * @param {number} [preloadRadius=1] - Number of adjacent slides to keep hydrated on each side.
 * @returns {Set<number>} Set of hydrated slide indices.
 */
export function getHydratedSlideIndices(totalSlides, activeIndex, preloadRadius = 1) {
    const keep = new Set();
    if (!Number.isFinite(totalSlides) || totalSlides <= 0) {
        return keep;
    }

    const count = Math.floor(totalSlides);
    const radius = Math.max(0, Math.floor(Number.isFinite(preloadRadius) ? preloadRadius : 1));
    const normalizedActive = ((Math.floor(Number.isFinite(activeIndex) ? activeIndex : 0) % count) + count) % count;

    keep.add(normalizedActive);
    for (let offset = 1; offset <= radius; offset++) {
        keep.add((normalizedActive + offset) % count);
        keep.add(((normalizedActive - offset) % count + count) % count);
    }
    return keep;
}

/**
 * Hydrates `src` from `data-slide-src` on the active and adjacent slides, pre-decodes neighbors,
 * and unloads `src` from distant slides so multi-megapixel bitmaps do not stay pinned in RAM.
 *
 * @param {HTMLElement|null} viewerEl - Container holding `.slide` elements (`#slide-viewer`).
 * @param {number} activeIndex - Index of the currently active slide.
 * @param {number} [preloadRadius=1] - Number of neighbor slides on each side to keep hydrated.
 */
export function syncSlideImageHydration(viewerEl, activeIndex, preloadRadius = 1) {
    if (!viewerEl || typeof viewerEl.querySelectorAll !== 'function') {
        return;
    }

    const slides = Array.from(viewerEl.querySelectorAll('.slide'));
    if (slides.length === 0) {
        return;
    }

    const keepSet = getHydratedSlideIndices(slides.length, activeIndex, preloadRadius);
    const normalizedActive = ((Math.floor(Number.isFinite(activeIndex) ? activeIndex : 0) % slides.length) + slides.length) % slides.length;

    const hydrateSlideImages = (slideEl, priority, decodeNeighbor) => {
        if (!slideEl) return;
        const imgs = slideEl.querySelectorAll('img[data-slide-src]');
        imgs.forEach((img) => {
            const targetSrc = img.getAttribute('data-slide-src');
            if (!targetSrc) return;
            img.setAttribute('decoding', 'async');
            img.setAttribute('fetchpriority', priority);
            if (img.getAttribute('src') !== targetSrc) {
                img.setAttribute('src', targetSrc);
                if (decodeNeighbor && typeof img.decode === 'function') {
                    img.decode().catch(() => {});
                }
            }
        });
    };

    // Hydrate active slide first with high fetchpriority
    hydrateSlideImages(slides[normalizedActive], 'high', false);

    // Hydrate neighbors with low priority and async decode
    keepSet.forEach((idx) => {
        if (idx === normalizedActive) return;
        hydrateSlideImages(slides[idx], 'low', true);
    });

    // Unload distant slides so decoded bitmaps can be reclaimed
    slides.forEach((slideEl, idx) => {
        if (keepSet.has(idx)) return;
        const imgs = slideEl.querySelectorAll('img[data-slide-src]');
        imgs.forEach((img) => {
            img.setAttribute('fetchpriority', 'low');
            if (img.hasAttribute('src')) {
                img.removeAttribute('src');
            }
        });
    });
}


