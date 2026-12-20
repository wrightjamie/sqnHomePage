// js/displayboard/registry.js
import { renderTextSlide } from './slides/text-slide.js';
import { renderImageSlide } from './slides/image-slide.js';
import { renderQRSlide } from './slides/qr-slide.js';
import { renderProgrammeSlide } from './slides/programme-slide.js';

/**
 * Creates the slide-type registry unifying render, pagination, data loading, and settings metadata
 * across all 8 displayboard slide types.
 *
 * @param {Object} controllers
 * @param {Object} controllers.awards
 * @param {Object} controllers.map
 * @param {Object} controllers.orgChart
 * @param {Object} controllers.flights
 * @returns {Record<string, Object>}
 */
export function createSlideRegistry({ awards, map, orgChart, flights }) {
    return {
        text: {
            renderContent: (slide, data, titleHtml, opts) => renderTextSlide(slide, data, titleHtml, opts)
        },
        image: {
            renderContent: (slide, data, titleHtml, opts) => renderImageSlide(slide, data, titleHtml, opts)
        },
        programme: {
            renderContent: (slide, data, titleHtml, opts) => renderProgrammeSlide(slide, data, titleHtml, opts)
        },
        qr: {
            renderContent: (slide, data, titleHtml, opts) => renderQRSlide(slide, data, titleHtml, opts)
        },
        awards: {
            isMultiPage: true,
            buildPages: (slide, data, opts) => awards.buildPages(slide, data, opts),
            ensureData: (force) => awards.ensureLoaded(force),
            openEditor: (slideId) => awards.openDialog(slideId)
        },
        map: {
            settingsAction: 'openMapSettings',
            renderFull: (slide, data, opts) => map.renderMarkup(slide, data, opts.editMode),
            ensureData: (force) => map.ensureLoaded(force),
            openEditor: (slideId) => map.openDialog(slideId)
        },
        org_chart: {
            settingsAction: 'openOrgChartSettings',
            renderFull: (slide, data, opts) => orgChart.renderMarkup(slide, data, opts.editMode),
            ensureData: (force) => orgChart.ensureLoaded(force),
            openEditor: (slideId) => orgChart.openDialog(slideId)
        },
        flights: {
            isMultiPage: true,
            settingsAction: 'openFlightsSettings',
            buildPages: (slide, data, opts) => flights.buildPages(slide, data, opts),
            ensureData: (force) => flights.ensureLoaded(force),
            openEditor: (slideId) => flights.openDialog(slideId)
        }
    };
}
