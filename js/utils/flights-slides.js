// js/utils/flights-slides.js
import { escapeHtml } from './sanitize.js';
import { getRankMeta } from './awards-catalogue.js';

function renderFlightHeader(slide, data, editMode) {
    const titleText = data?.title || 'Squadron Flights';
    const titleHtml = editMode
        ? `<div class="editable-container" data-action="startEdit" data-id="${escapeHtml(slide.id)}" data-field="title">
                <h1>${escapeHtml(titleText)}</h1>
                <span class="material-symbols-outlined edit-marker">edit</span>
           </div>`
        : `<h1>${escapeHtml(titleText)}</h1>`;

    const settingsBtn = editMode
        ? `<button type="button" class="btn-primary flights-settings-btn" data-action="openFlightsSettings" data-id="${escapeHtml(slide.id)}" title="Flights Slide Settings"><span class="material-symbols-outlined">tune</span></button>`
        : '';

    return `
        <header class="flights-slide-header">
            <div class="flights-slide-title-group">
                ${titleHtml}
            </div>
            ${settingsBtn ? `<div class="flights-slide-header-meta">${settingsBtn}</div>` : ''}
        </header>
    `;
}

function renderMemberChip(member, isNco) {
    const rankMeta = getRankMeta(member.rank || (isNco ? 'Sgt' : 'Cdt'));
    const iconHtml = isNco && rankMeta.icon
        ? `<img src="${escapeHtml(rankMeta.icon)}" alt="" class="flight-rank-svg">`
        : '';
    const rankLabel = isNco ? `<span class="flight-member-rank">${escapeHtml(rankMeta.rank)}</span> ` : '';
    const roleHtml = member.role_label
        ? `<span class="flight-member-role">${escapeHtml(member.role_label)}</span>`
        : '';
    return `
        <span class="flight-member-chip${isNco ? ' flight-member-chip--nco' : ''}">
            ${iconHtml}
            <span class="flight-member-text">
                <span class="flight-member-name">${rankLabel}${escapeHtml(member.display_name || '')}</span>
                ${roleHtml}
            </span>
        </span>
    `;
}

function renderFlightCard(flight, showCounts, forceFullWidth = false) {
    const pos = ['top', 'left', 'right', 'bottom'].includes(flight.position) ? flight.position : 'left';
    const accent = ['gold', 'deep-blue', 'light-blue', 'red'].includes(flight.accent_color)
        ? flight.accent_color
        : 'deep-blue';

    const ncos = Array.isArray(flight.ncos) ? flight.ncos : [];
    const cadets = Array.isArray(flight.cadets) ? flight.cadets : [];
    const totalCount = ncos.length + cadets.length;

    const countPill = showCounts
        ? `<span class="flight-count-pill">${totalCount}</span>`
        : '';

    const ncosBand = ncos.length > 0
        ? `<div class="flight-nco-band">
                ${pos !== 'top' ? '<div class="flight-section-label">Flight NCOs</div>' : ''}
                <div class="flight-nco-list">${ncos.map((n) => renderMemberChip(n, true)).join('')}</div>
           </div>`
        : '';

    const cadetsBand = cadets.length > 0
        ? `<div class="flight-cadets-band">
                <div class="flight-cadets-grid${pos === 'bottom' ? ' flight-cadets-grid--wide' : ''}">
                    ${cadets.map((c) => renderMemberChip(c, false)).join('')}
                </div>
           </div>`
        : (ncos.length === 0 ? '<p class="flight-empty-note">No members assigned.</p>' : '');

    const posClass = forceFullWidth ? 'flight-card--full' : `flight-card--pos-${pos}`;

    return `
        <article class="flight-card ${posClass} flight-accent--${escapeHtml(accent)}">
            <div class="flight-card-head">
                <h2>${escapeHtml(flight.name || 'Flight')}</h2>
                ${countPill}
            </div>
            ${ncosBand}
            ${cadetsBand}
        </article>
    `;
}

/**
 * Builds one or more virtual pages for a Flights slide (`board` or `per_flight` mode).
 *
 * @param {Object} slide - Slide DB record.
 * @param {Object} data - Parsed slide content.
 * @param {Array<Object>} flightsList - Flights ordered by position & sort_order.
 * @param {{ editMode?: boolean }} [options] - Render options.
 * @returns {{ pages: Array<string>, skipInPlayback: boolean }}
 */
export function buildFlightsSlidePages(slide, data, flightsList, options = {}) {
    const editMode = Boolean(options.editMode);
    const flights = Array.isArray(flightsList) ? flightsList : [];
    const showCounts = data?.showCounts !== false;
    const layout = data?.layout === 'per_flight' ? 'per_flight' : 'board';

    if (flights.length === 0) {
        return {
            skipInPlayback: !editMode,
            pages: [`
                <div class="slide-content slide-content-flights">
                    ${renderFlightHeader(slide, data, editMode)}
                    <div class="awards-empty-state">
                        <span class="material-symbols-outlined">groups</span>
                        <p>No flights configured yet. Add flights in Admin &rarr; Squadron &rarr; Flights.</p>
                    </div>
                </div>
            `]
        };
    }

    if (layout === 'per_flight') {
        const pages = flights.map((flight) => `
            <div class="slide-content slide-content-flights">
                ${renderFlightHeader(slide, data, editMode)}
                <div class="flights-board-grid flights-board-grid--single">
                    ${renderFlightCard(flight, showCounts, true)}
                </div>
            </div>
        `);
        return { pages, skipInPlayback: false };
    }

    const cardsHtml = flights.map((f) => renderFlightCard(f, showCounts, false)).join('');
    return {
        skipInPlayback: false,
        pages: [`
            <div class="slide-content slide-content-flights">
                ${renderFlightHeader(slide, data, editMode)}
                <div class="flights-board-grid">
                    ${cardsHtml}
                </div>
            </div>
        `]
    };
}
