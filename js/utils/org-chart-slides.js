// js/utils/org-chart-slides.js
import { escapeHtml, sanitizeUrl } from './sanitize.js';

const RANK_INSIGNIA_MAP = {
    'wg cdr': 'images/ranks/wg_cdr.svg',
    'wing commander': 'images/ranks/wg_cdr.svg',
    'sqn ldr': 'images/ranks/sqn_ldr.svg',
    'squadron leader': 'images/ranks/sqn_ldr.svg',
    'flt lt': 'images/ranks/flt_lt.svg',
    'flight lieutenant': 'images/ranks/flt_lt.svg',
    'fg off': 'images/ranks/fg_off.svg',
    'flg off': 'images/ranks/fg_off.svg',
    'flying officer': 'images/ranks/fg_off.svg',
    'plt off': 'images/ranks/plt_off.svg',
    'pilot officer': 'images/ranks/plt_off.svg',
    'wo': 'images/ranks/wo.svg',
    'warrant officer': 'images/ranks/wo.svg',
    'ci': 'images/ranks/ci.svg',
    'civilian instructor': 'images/ranks/ci.svg',
    'cwo': 'images/ranks/cwo.svg',
    'cadet warrant officer': 'images/ranks/cwo.svg',
    'fs': 'images/ranks/fsgt.svg',
    'fsgt': 'images/ranks/fsgt.svg',
    'flight sergeant': 'images/ranks/fsgt.svg',
    'sgt': 'images/ranks/sgt.svg',
    'sergeant': 'images/ranks/sgt.svg',
    'cpl': 'images/ranks/cpl.svg',
    'corporal': 'images/ranks/cpl.svg',
    'cdt': 'images/ranks/cdt.svg',
    'cadet': 'images/ranks/cdt.svg'
};

/**
 * Resolves a RAFAC adult or cadet rank string to an existing SVG insignia asset, or null if unmapped.
 *
 * @param {string} rank - Rank string.
 * @returns {string|null} Relative SVG path or null.
 */
export function getOrgRankInsignia(rank) {
    const norm = String(rank ?? '').trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
    if (!norm) return null;
    return RANK_INSIGNIA_MAP[norm] || null;
}

function renderPersonCard(member) {
    const safePhoto = member.photoUrl ? sanitizeUrl(member.photoUrl) : '';
    const insignia = !safePhoto ? getOrgRankInsignia(member.rank) : null;
    let avatarHtml = '';
    if (safePhoto) {
        avatarHtml = `<img src="${escapeHtml(safePhoto)}" alt="${escapeHtml(member.name || '')}" class="org-person-photo">`;
    } else if (insignia) {
        avatarHtml = `<div class="org-person-insignia-wrap"><img src="${escapeHtml(insignia)}" alt="${escapeHtml(member.rank || '')}" class="org-person-insignia"></div>`;
    } else {
        avatarHtml = `<div class="org-person-insignia-wrap org-person-insignia-fallback">${escapeHtml(member.rank || 'RAF')}</div>`;
    }

    const displayTitle = [member.rank, member.name].filter(Boolean).join(' ').trim() || 'Vacant';
    return `
        <article class="org-person-card">
            ${avatarHtml}
            <div class="org-person-meta">
                <div class="org-person-name">${escapeHtml(displayTitle)}</div>
                ${member.role ? `<div class="org-person-role">${escapeHtml(member.role)}</div>` : ''}
            </div>
        </article>
    `;
}

function renderTierMembers(members) {
    const list = Array.isArray(members) ? members : [];
    const hasGroups = list.some((m) => String(m.group || '').trim() !== '');
    if (!hasGroups) {
        return `<div class="org-tier-cards">${list.map(renderPersonCard).join('')}</div>`;
    }

    const groupMap = new Map();
    for (const m of list) {
        const key = String(m.group || '').trim() || 'General';
        if (!groupMap.has(key)) groupMap.set(key, []);
        groupMap.get(key).push(m);
    }

    const groupsHtml = Array.from(groupMap.entries()).map(([groupName, groupMembers]) => `
        <div class="org-subgroup">
            <h4 class="org-subgroup-title">${escapeHtml(groupName)}</h4>
            <div class="org-subgroup-cards">${groupMembers.map(renderPersonCard).join('')}</div>
        </div>
    `).join('');

    return `<div class="org-subgroups">${groupsHtml}</div>`;
}

/**
 * Builds the HTML markup for a Tiered Hierarchy Band Org Chart slide.
 *
 * @param {Object} slide - Slide DB record.
 * @param {Object} data - Parsed slide JSON content.
 * @param {Array<Object>} orgCharts - Saved org charts list.
 * @param {boolean} editMode - Whether edit mode is active.
 * @returns {string} HTML string for `.slide-content`.
 */
export function buildOrgChartSlideMarkup(slide, data, orgCharts, editMode = false) {
    const charts = Array.isArray(orgCharts) ? orgCharts : [];
    const chart = charts.find((c) => Number(c.id) === Number(data?.orgChartId)) || charts[0] || null;
    const titleText = data?.title || chart?.name || 'Organisation Chart';
    const subtitleText = chart?.subtitle || '';

    const titleHtml = editMode
        ? `<div class="editable-container" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="title">
                <h1>${escapeHtml(titleText)}</h1>
                <span class="material-symbols-outlined edit-marker">edit</span>
           </div>`
        : `<h1>${escapeHtml(titleText)}</h1>`;

    const settingsBtn = editMode
        ? `<button type="button" class="btn-primary org-settings-btn" data-action="openOrgChartSettings" data-id="${escapeHtml(slide.id)}" title="Org Chart Slide Settings"><span class="material-symbols-outlined">tune</span></button>`
        : '';

    let bodyHtml = '';
    if (!chart || !Array.isArray(chart.tiers) || chart.tiers.length === 0) {
        bodyHtml = `<div class="awards-empty-state"><span class="material-symbols-outlined">account_tree</span><p>No org chart selected or no members configured yet.</p></div>`;
    } else {
        bodyHtml = `<div class="org-tiers-stack">` + chart.tiers.map((tier, idx) => {
            const accent = ['gold', 'deep-blue', 'light-blue', 'red'].includes(tier.accent) ? tier.accent : 'deep-blue';
            const primaryClass = idx === 0 ? ' org-tier--primary' : '';
            return `
                <section class="org-tier org-tier--${escapeHtml(accent)}${primaryClass}">
                    ${tier.title ? `<h2 class="org-tier-title">${escapeHtml(tier.title)}</h2>` : ''}
                    ${renderTierMembers(tier.members)}
                </section>
            `;
        }).join('') + `</div>`;
    }

    return `
        <div class="slide-content slide-content-org-chart">
            <header class="org-slide-header">
                <div class="org-slide-title-group">
                    ${titleHtml}
                    ${subtitleText ? `<p class="org-slide-subtitle">${escapeHtml(subtitleText)}</p>` : ''}
                </div>
                ${settingsBtn ? `<div class="org-slide-header-meta">${settingsBtn}</div>` : ''}
            </header>
            <div class="org-slide-body">
                ${bodyHtml}
            </div>
        </div>
    `;
}
