// js/utils/awards-slides.js
import { escapeHtml, sanitizeUrl } from './sanitize.js';
import {
    AWARD_CATEGORIES,
    getBadgeMeta,
    getCategoryMeta,
    getRankMeta,
    compareCadetSeniority,
    isHiddenAward,
    normalizeAwardCategoryLevel
} from './awards-catalogue.js';

/**
 * Filters out hidden awards and normalizes legacy category/level pairs.
 *
 * @param {Array<Object>} awardsList - Raw award records.
 * @returns {Array<Object>} Filtered and normalized award records.
 */
function prepareVisibleAwards(awardsList) {
    const prepared = [];
    for (const award of (awardsList || [])) {
        if (!award) continue;
        if (isHiddenAward(award.category, award.level)) continue;
        const normalized = normalizeAwardCategoryLevel(award.category, award.level);
        if (isHiddenAward(normalized.category, normalized.level)) continue;
        prepared.push({
            ...award,
            category: normalized.category,
            level: normalized.level
        });
    }
    return prepared;
}

/**
 * Subtracts whole calendar months from an ISO YYYY-MM-DD date string, clamping to month-end.
 *
 * @param {string} refIsoDate - ISO date string (YYYY-MM-DD).
 * @param {number} months - Number of months to subtract.
 * @returns {string} ISO YYYY-MM-DD cutoff date.
 */
export function subtractMonthsIso(refIsoDate, months) {
    const match = String(refIsoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const now = match
        ? { y: parseInt(match[1], 10), m: parseInt(match[2], 10), d: parseInt(match[3], 10) }
        : (() => {
            const d = new Date();
            return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
        })();

    const totalMonths = (now.y * 12 + (now.m - 1)) - Math.max(0, months);
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = ((totalMonths % 12) + 12) % 12 + 1;
    const daysInTarget = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    const clampedDay = Math.min(now.d, daysInTarget);

    return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Resolves an inclusive YYYY-MM-DD cutoff date for a timeline preset, or null for 'all'.
 *
 * @param {string} timeline - '1m' | '3m' | '6m' | 'since' | 'all'.
 * @param {string} [sinceDate] - Explicit YYYY-MM-DD when timeline === 'since'.
 * @param {string} [refDateStr] - Reference YYYY-MM-DD (defaults to today).
 * @returns {string|null} Cutoff ISO date or null.
 */
export function resolveTimelineCutoff(timeline, sinceDate = '', refDateStr = null) {
    const todayIso = refDateStr || new Date().toISOString().slice(0, 10);
    if (timeline === '1m') return subtractMonthsIso(todayIso, 1);
    if (timeline === '3m') return subtractMonthsIso(todayIso, 3);
    if (timeline === '6m') return subtractMonthsIso(todayIso, 6);
    if (timeline === 'since' && /^\d{4}-\d{2}-\d{2}$/.test(String(sinceDate || '').trim())) {
        return String(sinceDate).trim();
    }
    return null;
}

/**
 * Filters awards by timeline cutoff and optional reference upper bound.
 *
 * @param {Array<Object>} awardsList - Stored award rows.
 * @param {string} timeline - Timeline mode.
 * @param {string} [sinceDate] - Explicit date for 'since'.
 * @param {string} [refDateStr] - Optional reference date for testing.
 * @returns {Array<Object>} Filtered awards.
 */
export function filterAwardsByTimeline(awardsList, timeline = 'all', sinceDate = '', refDateStr = null) {
    const list = Array.isArray(awardsList) ? awardsList : [];
    const cutoff = resolveTimelineCutoff(timeline, sinceDate, refDateStr);
    if (!cutoff) return list;
    return list.filter((a) => String(a.awarded_date || '') >= cutoff);
}

/**
 * Deduplicates awards to keep only each cadet's highest tierOrder within each category.
 *
 * @param {Array<Object>} awardsList - Award rows.
 * @returns {Array<Object>} Deduplicated awards.
 */
export function deduplicateHighestTierPerCadet(awardsList) {
    const bestByCadetCategory = new Map();
    for (const item of awardsList || []) {
        const meta = getBadgeMeta(item.category, item.level);
        const key = `${item.cadet_key || item.display_name}|${item.category}`;
        const existing = bestByCadetCategory.get(key);
        if (
            !existing ||
            meta.tierOrder > existing.tierOrder ||
            (meta.tierOrder === existing.tierOrder && String(item.awarded_date || '') > String(existing.award.awarded_date || ''))
        ) {
            bestByCadetCategory.set(key, { tierOrder: meta.tierOrder, award: item });
        }
    }
    return Array.from(bestByCadetCategory.values()).map((entry) => entry.award);
}

/**
 * Splits items evenly across pages so no page ends with an awkward tiny orphan.
 * E.g. 13 items with maxPerPage=6 -> 3 pages of [5, 4, 4]; 12 items -> [6, 6].
 *
 * @param {Array<*>} items - Items to paginate.
 * @param {number} maxPerPage - Maximum items allowed on a single page.
 * @returns {Array<Array<*>>} Balanced pages.
 */
export function balanceItemsIntoPages(items, maxPerPage) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const cap = Math.max(1, maxPerPage);
    const numPages = Math.ceil(items.length / cap);
    const baseSize = Math.floor(items.length / numPages);
    const remainder = items.length % numPages;

    const pages = [];
    let offset = 0;
    for (let p = 0; p < numPages; p++) {
        const size = baseSize + (p < remainder ? 1 : 0);
        pages.push(items.slice(offset, offset + size));
        offset += size;
    }
    return pages;
}

/**
 * Packs weighted cards (span 1, 2, or 3) into 3-column x 2-row TV grid pages
 * without allowing a wide card to wrap onto an overflowing 3rd row.
 *
 * @param {Array<Object>} cards - Cards with `.colSpan` (1|2|3).
 * @returns {Array<Array<Object>>} Pages of packed cards.
 */
export function packRecentCardsIntoGridPages(cards) {
    if (!Array.isArray(cards) || cards.length === 0) return [];
    const pages = [];
    let currentPage = [];
    let row = 0;
    let col = 0;

    for (const card of cards) {
        const span = Math.min(3, Math.max(1, Number(card.colSpan || 1)));
        if (col + span > 3) {
            row++;
            col = 0;
        }
        if (row >= 2) {
            pages.push(currentPage);
            currentPage = [];
            row = 0;
            col = 0;
        }
        currentPage.push(card);
        col += span;
        if (col >= 3) {
            row++;
            col = 0;
        }
    }

    if (currentPage.length > 0) {
        pages.push(currentPage);
    }
    return pages;
}

/**
 * Formats an ISO date (YYYY-MM-DD) for displayboard presentation (e.g. "16 Nov 2026").
 *
 * @param {string} isoDate - Date string.
 * @returns {string} Formatted date.
 */
function formatAwardDate(isoDate) {
    const s = String(isoDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const [y, m, d] = s.split('-').map((n) => parseInt(n, 10));
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Renders a compact rank icon + `Rank I. Surname` recipient chip.
 *
 * @param {string} rank - Cadet rank.
 * @param {string} displayName - Initial. Surname.
 * @param {boolean} [showIcon=true] - Whether to include rank SVG.
 * @returns {string} HTML string.
 */
function renderRecipientChip(rank, displayName, showIcon = true) {
    const rankMeta = getRankMeta(rank);
    const iconHtml = showIcon && rankMeta.icon
        ? `<img src="${escapeHtml(rankMeta.icon)}" alt="" class="award-rank-svg">`
        : '';
    return `<span class="award-recipient-chip">${iconHtml}<span class="award-recipient-rank">${escapeHtml(rankMeta.rank)}</span> <span>${escapeHtml(displayName || '')}</span></span>`;
}

/**
 * Renders a human-friendly timeline subtitle.
 *
 * @param {Object} data - Slide config.
 * @returns {string} Subtitle string.
 */
function describeTimeline(data) {
    switch (data.timeline) {
        case '1m': return 'Last 1 Month';
        case '3m': return 'Last 3 Months';
        case '6m': return 'Last 6 Months';
        case 'since': return data.sinceDate ? `Since ${formatAwardDate(data.sinceDate)}` : 'Recent';
        case 'all':
        default:
            return 'All Current Cadets';
    }
}

/**
 * Renders the top header bar shared by Honour, Recent, and Summary award slides.
 */
function renderAwardsHeader(slide, data, subtitle, editMode) {
    const titleText = data.title || (
        data.mode === 'honour' ? `${data.category || 'Awards'} Roll of Honour` :
        data.mode === 'summary' ? 'Squadron Qualification Summary' :
        'Recent Cadet Awards'
    );

    const titleHtml = editMode
        ? `<div class="editable-container" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="title">
                <h1>${escapeHtml(titleText)}</h1>
                <span class="material-symbols-outlined edit-marker">edit</span>
           </div>`
        : `<h1>${escapeHtml(titleText)}</h1>`;

    const metaHtml = editMode
        ? `<div class="awards-slide-header-meta">
                <button type="button" class="btn-primary awards-settings-btn" data-action="openAwardsSettings" data-id="${escapeHtml(slide.id)}" title="Awards Slide Settings"><span class="material-symbols-outlined">settings</span></button>
           </div>`
        : '';

    return `
        <header class="awards-slide-header">
            <div class="awards-slide-title-group">
                ${titleHtml}
                <p class="awards-slide-subtitle">${escapeHtml(subtitle)}</p>
            </div>
            ${metaHtml}
        </header>
    `;
}

/**
 * Mode 1: Individual Award Slide (Presentation Photo + Badge & Recipient Plaque).
 */
function buildIndividualAwardPage(slide, data, editMode) {
    const badge = getBadgeMeta(data.category, data.level);
    const rankMeta = getRankMeta(data.rank || 'Cdt');
    const recipientText = [rankMeta.rank, data.recipient || ''].filter(Boolean).join(' ').trim() || 'Cadet Recipient';
    const awardLine = [badge.category && badge.category !== 'Special' ? badge.category : '', badge.shortLabel || data.level || '']
        .filter(Boolean)
        .join(' — ');
    const dateText = data.awardedDate ? formatAwardDate(data.awardedDate) : '';

    const safeImageUrl = data.imageUrl ? sanitizeUrl(data.imageUrl) : '';
    const focusX = Number(data.focusX ?? 50);
    const focusY = Number(data.focusY ?? 50);

    let mediaHtml = '';
    if (safeImageUrl) {
        mediaHtml = `
            <div class="awards-individual-photo-wrap">
                <img src="${escapeHtml(safeImageUrl)}" alt="${escapeHtml(data.title || recipientText)}" style="object-position: ${focusX}% ${focusY}%;">
            </div>
        `;
    } else {
        mediaHtml = `
            <div class="awards-individual-photo-wrap awards-individual-photo-placeholder">
                <span class="material-symbols-outlined">add_a_photo</span>
                <span>${editMode ? 'Click to select a presentation photo' : 'Cadet Achievement'}</span>
            </div>
        `;
    }

    if (editMode) {
        mediaHtml = `
            <div class="editable-container editable-image-action flex-center" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="image">
                ${mediaHtml}
                <span class="material-symbols-outlined edit-marker">image</span>
            </div>
        `;
    } else {
        mediaHtml = `<div class="image-action-container">${mediaHtml}</div>`;
    }

    let descHtml = '';
    if (data.description || editMode) {
        const inner = data.description
            ? escapeHtml(data.description)
            : (editMode ? 'Click to add citation or notes...' : '');
        if (inner) {
            descHtml = editMode
                ? `<div class="editable-container awards-plaque-desc editable-desc" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="description">${inner}<span class="material-symbols-outlined edit-marker">edit</span></div>`
                : `<p class="awards-plaque-desc">${inner}</p>`;
        }
    }

    const titleHtml = editMode
        ? `<div class="editable-container" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="title">
                <h1>${escapeHtml(data.title || 'Cadet Achievement')}</h1>
                <span class="material-symbols-outlined edit-marker">edit</span>
           </div>`
        : (data.title ? `<h1>${escapeHtml(data.title)}</h1>` : '');

    const settingsBtn = editMode
        ? `<button type="button" class="btn-primary awards-settings-btn awards-settings-floating" data-action="openAwardsSettings" data-id="${escapeHtml(slide.id)}" title="Awards Slide Settings"><span class="material-symbols-outlined">settings</span></button>`
        : '';

    const badgeImgHtml = badge.badgeUrl
        ? `<img src="${escapeHtml(badge.badgeUrl)}" alt="${escapeHtml(awardLine)}" class="awards-plaque-badge">`
        : `<span class="material-symbols-outlined awards-plaque-badge-fallback">military_tech</span>`;

    const rankImgHtml = rankMeta.icon
        ? `<img src="${escapeHtml(rankMeta.icon)}" alt="" class="awards-plaque-rank-svg">`
        : '';

    const html = `
        <div class="slide-content slide-content-awards slide-content-awards--individual">
            ${settingsBtn}
            <div class="awards-individual-topbar">
                ${titleHtml}
            </div>
            <div class="awards-individual-stage">
                ${mediaHtml}
                <aside class="awards-individual-plaque awards-tier--${escapeHtml(badge.tierTheme)}">
                    <div class="awards-plaque-badge-box">
                        ${badgeImgHtml}
                    </div>
                    <div class="awards-plaque-details">
                        <div class="awards-plaque-recipient">
                            ${rankImgHtml}
                            <span>${escapeHtml(recipientText)}</span>
                        </div>
                        ${awardLine ? `<div class="awards-plaque-award">${escapeHtml(awardLine)}</div>` : ''}
                        ${dateText ? `<div class="awards-plaque-date">Awarded ${escapeHtml(dateText)}</div>` : ''}
                        ${descHtml}
                    </div>
                </aside>
            </div>
        </div>
    `;

    return { skipInPlayback: false, pages: [html], mode: 'individual' };
}

/**
 * Mode 2: Roll of Honour (single category across all its tiers).
 */
function buildHonourPages(slide, data, awardsList, editMode, refDateStr) {
    const category = data.category && data.category !== 'all' ? data.category : 'DofE';
    let rows = prepareVisibleAwards(awardsList).filter(
        (a) => String(a.category || '').toLowerCase() === category.toLowerCase()
    );
    if (data.timeline && data.timeline !== 'all') {
        rows = filterAwardsByTimeline(rows, data.timeline, data.sinceDate, refDateStr);
    }
    if (data.highestOnly !== false) {
        rows = deduplicateHighestTierPerCadet(rows);
    }

    if (rows.length === 0) {
        const emptyHtml = `
            <div class="slide-content slide-content-awards">
                ${renderAwardsHeader(slide, data, `${category} — Roll of Honour`, editMode)}
                <div class="awards-empty-state">
                    <span class="material-symbols-outlined">emoji_events</span>
                    <h2>No Award Holders Found</h2>
                    <p>No current ${escapeHtml(category)} award holders match this slide. It will be skipped automatically during playback.</p>
                </div>
            </div>
        `;
        return { skipInPlayback: true, pages: [emptyHtml], mode: 'honour' };
    }

    const catMeta = getCategoryMeta(category);
    const tierBuckets = new Map();

    // Seed tiers highest-to-lowest for official categories
    if (catMeta) {
        const ordered = [...catMeta.levels].sort((a, b) => b.tierOrder - a.tierOrder);
        for (const lvl of ordered) {
            tierBuckets.set(lvl.label, { meta: { category: catMeta.name, ...lvl }, recipients: [] });
        }
    }

    for (const row of rows) {
        const meta = getBadgeMeta(category, row.level);
        if (!tierBuckets.has(meta.label)) {
            tierBuckets.set(meta.label, { meta, recipients: [] });
        }
        tierBuckets.get(meta.label).recipients.push(row);
    }

    const activeTiers = [];
    for (const bucket of tierBuckets.values()) {
        if (bucket.recipients.length === 0) continue;
        bucket.recipients.sort(compareCadetSeniority);
        // Chunk large single-tier cohorts (> 24 names) so every page fits on TV
        const chunks = balanceItemsIntoPages(bucket.recipients, 24);
        chunks.forEach((chunk, idx) => {
            activeTiers.push({
                meta: bucket.meta,
                totalInTier: bucket.recipients.length,
                partLabel: chunks.length > 1 ? `(${idx + 1}/${chunks.length})` : '',
                recipients: chunk
            });
        });
    }

    // Group tier cards into pages respecting <= 24 total recipients or <= 4 tier columns per page
    const pagesData = [];
    let currentTiers = [];
    let currentNamesCount = 0;

    for (const tierCard of activeTiers) {
        if (currentTiers.length > 0 && (currentTiers.length >= 4 || currentNamesCount + tierCard.recipients.length > 26)) {
            pagesData.push(currentTiers);
            currentTiers = [];
            currentNamesCount = 0;
        }
        currentTiers.push(tierCard);
        currentNamesCount += tierCard.recipients.length;
    }
    if (currentTiers.length > 0) {
        pagesData.push(currentTiers);
    }

    const subtitle = `${category} · ${rows.length} ${rows.length === 1 ? 'Holder' : 'Holders'}${data.highestOnly !== false ? ' (Highest Level Held)' : ''}`;
    const pages = pagesData.map((tierCols) => {
        const colsHtml = tierCols.map((col) => {
            const badgeImg = col.meta.badgeUrl
                ? `<img src="${escapeHtml(col.meta.badgeUrl)}" alt="" class="award-card-badge">`
                : `<span class="material-symbols-outlined award-card-badge-fallback">military_tech</span>`;
            const chipsHtml = col.recipients.map((r) => renderRecipientChip(r.rank, r.display_name, true)).join('');
            return `
                <article class="award-honour-col awards-tier--${escapeHtml(col.meta.tierTheme)}">
                    <div class="award-honour-col-head">
                        ${badgeImg}
                        <div class="award-honour-col-titles">
                            <h3>${escapeHtml(col.meta.shortLabel)} ${escapeHtml(col.partLabel)}</h3>
                            <span class="award-count-pill">${col.totalInTier}</span>
                        </div>
                    </div>
                    <div class="award-recipient-list">${chipsHtml}</div>
                </article>
            `;
        }).join('');

        return `
            <div class="slide-content slide-content-awards">
                ${renderAwardsHeader(slide, data, subtitle, editMode)}
                <div class="award-honour-grid" data-cols="${Math.min(4, Math.max(1, tierCols.length))}" style="--honour-cols: ${Math.min(4, Math.max(1, tierCols.length))};">
                    ${colsHtml}
                </div>
            </div>
        `;
    });

    return { skipInPlayback: false, pages, mode: 'honour' };
}

/**
 * Mode 3: Recent Awards (cards per badge earned within timeline + recipient lists).
 */
function buildRecentAwardPages(slide, data, awardsList, editMode, refDateStr) {
    const timeline = data.timeline || '3m';
    const visibleAwards = prepareVisibleAwards(awardsList);
    let filtered = filterAwardsByTimeline(visibleAwards, timeline, data.sinceDate, refDateStr);
    if (data.category && data.category !== 'all') {
        filtered = filtered.filter((a) => String(a.category || '').toLowerCase() === String(data.category).toLowerCase());
    }

    const subtitleBase = describeTimeline(data) + (data.category && data.category !== 'all' ? ` · ${data.category}` : '');

    if (filtered.length === 0) {
        const emptyHtml = `
            <div class="slide-content slide-content-awards">
                ${renderAwardsHeader(slide, data, subtitleBase, editMode)}
                <div class="awards-empty-state">
                    <span class="material-symbols-outlined">workspace_premium</span>
                    <h2>No Awards in This Period</h2>
                    <p>0 awards recorded for ${escapeHtml(subtitleBase)}. This slide is skipped automatically during playback.</p>
                </div>
            </div>
        `;
        return { skipInPlayback: true, pages: [emptyHtml], mode: 'recent' };
    }

    // Group by (category, level)
    const groupsMap = new Map();
    for (const item of filtered) {
        const key = `${item.category}|${item.level}`;
        if (!groupsMap.has(key)) {
            groupsMap.set(key, {
                category: item.category,
                level: item.level,
                meta: getBadgeMeta(item.category, item.level),
                latestDate: item.awarded_date,
                recipients: []
            });
        }
        const grp = groupsMap.get(key);
        if (String(item.awarded_date || '') > String(grp.latestDate || '')) {
            grp.latestDate = item.awarded_date;
        }
        grp.recipients.push(item);
    }

    // Order cards by most recent award date DESC, then tierOrder DESC, then count DESC
    const groups = Array.from(groupsMap.values()).sort((a, b) => {
        const dateCmp = String(b.latestDate || '').localeCompare(String(a.latestDate || ''));
        if (dateCmp !== 0) return dateCmp;
        if (b.meta.tierOrder !== a.meta.tierOrder) return b.meta.tierOrder - a.meta.tierOrder;
        return b.recipients.length - a.recipients.length;
    });

    // Build weighted cards, splitting unusually huge cohorts (> 30) cleanly
    const cards = [];
    for (const grp of groups) {
        grp.recipients.sort(compareCadetSeniority);
        const total = grp.recipients.length;
        const chunks = total > 30 ? balanceItemsIntoPages(grp.recipients, 24) : [grp.recipients];
        chunks.forEach((chunk, idx) => {
            const count = chunk.length;
            const colSpan = count >= 19 ? 3 : (count >= 9 ? 2 : 1);
            cards.push({
                category: grp.category,
                meta: grp.meta,
                totalCount: total,
                partLabel: chunks.length > 1 ? `(${idx + 1}/${chunks.length})` : '',
                recipients: chunk,
                colSpan
            });
        });
    }

    const pagesData = packRecentCardsIntoGridPages(cards);
    const subtitle = `${subtitleBase} · ${filtered.length} ${filtered.length === 1 ? 'Award' : 'Awards'}`;

    const pages = pagesData.map((pageCards) => {
        const cardsHtml = pageCards.map((card) => {
            const badgeImg = card.meta.badgeUrl
                ? `<img src="${escapeHtml(card.meta.badgeUrl)}" alt="" class="award-card-badge">`
                : `<span class="material-symbols-outlined award-card-badge-fallback">military_tech</span>`;
            const titleLabel = card.meta.shortLabel && card.meta.shortLabel !== card.category
                ? `${card.category} — ${card.meta.shortLabel}`
                : `${card.category} ${card.meta.label}`.trim();

            const chipsHtml = card.recipients.map((r) => renderRecipientChip(r.rank, r.display_name, false)).join('');
            return `
                <article class="award-badge-card award-badge-card--span-${card.colSpan} awards-tier--${escapeHtml(card.meta.tierTheme)}">
                    <div class="award-badge-card-head">
                        ${badgeImg}
                        <div class="award-badge-card-titles">
                            <h3>${escapeHtml(titleLabel)} ${escapeHtml(card.partLabel)}</h3>
                        </div>
                        <span class="award-count-pill">${card.totalCount}</span>
                    </div>
                    <div class="award-recipient-list award-recipient-list--cols-${card.colSpan}">
                        ${chipsHtml}
                    </div>
                </article>
            `;
        }).join('');

        return `
            <div class="slide-content slide-content-awards">
                ${renderAwardsHeader(slide, data, subtitle, editMode)}
                <div class="awards-grid-3x2">
                    ${cardsHtml}
                </div>
            </div>
        `;
    });

    return { skipInPlayback: false, pages, mode: 'recent' };
}

/**
 * Mode 4: Full List / Unit Qualification Summary (counts per level per category).
 */
function buildSummaryPages(slide, data, awardsList, editMode, refDateStr) {
    const timeline = data.timeline || 'all';
    const visibleAwards = prepareVisibleAwards(awardsList);
    let rows = filterAwardsByTimeline(visibleAwards, timeline, data.sinceDate, refDateStr);
    if (data.highestOnly !== false) {
        rows = deduplicateHighestTierPerCadet(rows);
    }

    const countsByCatLevel = new Map();
    for (const row of rows) {
        if (!countsByCatLevel.has(row.category)) {
            countsByCatLevel.set(row.category, new Map());
        }
        const lvlMap = countsByCatLevel.get(row.category);
        lvlMap.set(row.level, (lvlMap.get(row.level) || 0) + 1);
    }

    const hideEmpty = data.hideEmptyCategories !== false;
    const summaryCards = [];

    for (const cat of AWARD_CATEGORIES) {
        const lvlCounts = countsByCatLevel.get(cat.name) || new Map();
        const levelRows = cat.levels.map((lvl) => ({
            meta: lvl,
            count: lvlCounts.get(lvl.label) || 0
        }));
        const total = levelRows.reduce((acc, item) => acc + item.count, 0);
        if (hideEmpty && total === 0) continue;
        summaryCards.push({
            category: cat.name,
            total,
            levels: levelRows
        });
    }

    // Include any non-standard categories (e.g. Special) if present in rows
    for (const [catName, lvlMap] of countsByCatLevel.entries()) {
        if (getCategoryMeta(catName)) continue;
        const levelRows = Array.from(lvlMap.entries()).map(([lvl, count]) => ({
            meta: getBadgeMeta(catName, lvl),
            count
        }));
        const total = levelRows.reduce((acc, item) => acc + item.count, 0);
        if (total > 0) {
            summaryCards.push({ category: catName, total, levels: levelRows });
        }
    }

    const totalHolders = summaryCards.reduce((acc, c) => acc + c.total, 0);
    const subtitleBase = describeTimeline(data);

    if (totalHolders === 0) {
        const emptyHtml = `
            <div class="slide-content slide-content-awards">
                ${renderAwardsHeader(slide, data, subtitleBase, editMode)}
                <div class="awards-empty-state">
                    <span class="material-symbols-outlined">leaderboard</span>
                    <h2>No Award Data Available</h2>
                    <p>0 award holders match ${escapeHtml(subtitleBase)}. This slide is skipped automatically during playback.</p>
                </div>
            </div>
        `;
        return { skipInPlayback: true, pages: [emptyHtml], mode: 'summary' };
    }

    const classificationsCard = summaryCards.find((c) => c.category === 'Classifications');
    const otherCards = summaryCards.filter((c) => c.category !== 'Classifications');
    const pageEntries = [];
    if (classificationsCard) {
        pageEntries.push({ type: 'classifications', card: classificationsCard });
    }
    for (const chunk of balanceItemsIntoPages(otherCards, 4)) {
        pageEntries.push({ type: 'grid', cards: chunk });
    }

    const subtitle = `${subtitleBase} · ${totalHolders} Total Badges${data.highestOnly !== false ? ' (Highest Level per Category)' : ''}`;

    const pages = pageEntries.map((entry) => {
        if (entry.type === 'classifications') {
            const cls = entry.card;
            const tilesHtml = cls.levels.map((lvl) => {
                const badgeImg = lvl.meta.badgeUrl
                    ? `<img src="${escapeHtml(lvl.meta.badgeUrl)}" alt="" class="award-classification-badge">`
                    : `<span class="material-symbols-outlined award-card-badge-fallback">military_tech</span>`;
                return `
                    <article class="award-classification-tile awards-tier--${escapeHtml(lvl.meta.tierTheme)}">
                        ${badgeImg}
                        <h3 class="award-classification-label">${escapeHtml(lvl.meta.shortLabel)}</h3>
                        <span class="award-classification-count">${lvl.count}</span>
                    </article>
                `;
            }).join('');

            const clsSubtitle = `${subtitleBase} · Classifications (${cls.total} ${cls.total === 1 ? 'Cadet' : 'Cadets'})`;
            return `
                <div class="slide-content slide-content-awards">
                    ${renderAwardsHeader(slide, data, clsSubtitle, editMode)}
                    <div class="awards-classifications-showcase">
                        ${tilesHtml}
                    </div>
                </div>
            `;
        }

        const cardsHtml = entry.cards.map((cat) => {
            const rowsHtml = cat.levels.map((lvl) => {
                const badgeImg = lvl.meta.badgeUrl
                    ? `<img src="${escapeHtml(lvl.meta.badgeUrl)}" alt="" class="award-summary-badge">`
                    : `<span class="material-symbols-outlined award-summary-badge-fallback">military_tech</span>`;
                return `
                    <div class="award-summary-row awards-tier--${escapeHtml(lvl.meta.tierTheme)}">
                        ${badgeImg}
                        <span class="award-summary-label">${escapeHtml(lvl.meta.shortLabel)}</span>
                        <span class="award-summary-count">${lvl.count}</span>
                    </div>
                `;
            }).join('');

            return `
                <article class="award-summary-card">
                    <div class="award-summary-card-head">
                        <h3>${escapeHtml(cat.category)}</h3>
                        <span class="award-count-pill">${cat.total}</span>
                    </div>
                    <div class="award-summary-rows">${rowsHtml}</div>
                </article>
            `;
        }).join('');

        return `
            <div class="slide-content slide-content-awards">
                ${renderAwardsHeader(slide, data, subtitle, editMode)}
                <div class="awards-grid-summary">
                    ${cardsHtml}
                </div>
            </div>
        `;
    });

    return { skipInPlayback: false, pages, mode: 'summary' };
}

/**
 * Evaluates an `awards` slide against the loaded awards dataset and produces 1 or more
 * TV-sized HTML pages plus whether playback should skip the slide (when 0 matches).
 *
 * @param {Object} slide - Slide DB row `{ id, type, content }`.
 * @param {Object} data - Parsed slide JSON content.
 * @param {Array<Object>} awardsList - Awards rows from `api/awards.php?action=list`.
 * @param {Object} [options] - `{ editMode, refDateStr }`.
 * @returns {{ skipInPlayback: boolean, pages: Array<string>, mode: string }}
 */
export function buildAwardsSlidePages(slide, data, awardsList, { editMode = false, refDateStr = null } = {}) {
    const mode = data?.mode || 'recent';
    if (mode === 'individual') {
        return buildIndividualAwardPage(slide, data || {}, editMode);
    }
    if (mode === 'honour') {
        return buildHonourPages(slide, data || {}, awardsList, editMode, refDateStr);
    }
    if (mode === 'summary') {
        return buildSummaryPages(slide, data || {}, awardsList, editMode, refDateStr);
    }
    return buildRecentAwardPages(slide, data || {}, awardsList, editMode, refDateStr);
}
