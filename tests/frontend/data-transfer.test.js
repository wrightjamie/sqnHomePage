import {
    slugifyFilename,
    getExportDateStamp,
    validateAndSummarizeImport
} from '../../js/utils/data-transfer.js';
import { buildOrgChartSlideMarkup } from '../../js/utils/org-chart-slides.js';

describe('data-transfer utilities', () => {
    it('slugifies filenames and formats UTC export date stamps', () => {
        expect(slugifyFilename('Cumbria & Lancashire Wing Staff')).toBe('cumbria-and-lancashire-wing-staff');
        expect(slugifyFilename('   ***  ')).toBe('export');
        expect(getExportDateStamp(new Date('2026-12-20T14:30:00Z'))).toBe('2026-12-20');
    });

    it('rejects malformed or mismatched export envelopes', () => {
        expect(validateAndSummarizeImport(null, 'org_charts').ok).toBe(false);
        expect(validateAndSummarizeImport({}, 'org_charts').ok).toBe(false);
        const mismatch = validateAndSummarizeImport(
            { type: 'flights', schema_version: 1, data: { flights: [] } },
            'org_charts'
        );
        expect(mismatch.ok).toBe(false);
        expect(mismatch.error).toContain('Flight Lists');
        expect(validateAndSummarizeImport(
            { type: 'org_charts', schema_version: 9, data: { charts: [] } },
            'org_charts'
        ).ok).toBe(false);
    });

    it('validates and summarizes org_charts, flights, map_locations, and programme exports', () => {
        const orgRes = validateAndSummarizeImport({
            type: 'org_charts',
            schema_version: 1,
            data: {
                charts: [
                    {
                        name: 'Wing Staff',
                        tiers: [{ title: 'Command', accent: 'gold', members: [{ rank: 'Wg Cdr', name: 'A. Alpha' }] }]
                    }
                ]
            }
        }, 'org_charts');
        expect(orgRes.ok).toBe(true);
        expect(orgRes.meta.chartCount).toBe(1);
        expect(orgRes.meta.totalMembers).toBe(1);

        const flightRes = validateAndSummarizeImport({
            type: 'flights',
            schema_version: 1,
            data: {
                flights: [
                    { name: 'Tornado', ncos: [{ rank: 'FS', display_name: 'E. Taylor' }], cadets: [{ rank: 'Cdt', display_name: 'A. Smith' }] }
                ]
            }
        }, 'flights');
        expect(flightRes.ok).toBe(true);
        expect(flightRes.meta.totalNcos).toBe(1);
        expect(flightRes.meta.totalCadets).toBe(1);

        const mapRes = validateAndSummarizeImport({
            type: 'map_locations',
            schema_version: 1,
            data: {
                locations: [
                    { name: '2459 Sqn', category: 'Squadron' },
                    { name: 'RAF Cosford', category: 'RAF Station' }
                ]
            }
        }, 'map_locations');
        expect(mapRes.ok).toBe(true);
        expect(mapRes.meta.locationCount).toBe(2);

        const progRes = validateAndSummarizeImport({
            type: 'programme',
            schema_version: 1,
            data: {
                config: { uniforms: [{ name: 'No 1' }], activity_types: [], classifications: [], staff: [] },
                ncos: [{ name: 'J. Doe', rank: 'Sgt' }],
                months: { '2026_12': { parade_nights: [] }, '2026_1': { parade_nights: [] } }
            }
        }, 'programme');
        expect(progRes.ok).toBe(true);
        expect(progRes.meta.hasConfig).toBe(true);
        expect(progRes.meta.hasNcos).toBe(true);
        expect(progRes.meta.hasMonths).toBe(true);
        expect(progRes.meta.monthKeys).toEqual(['2026_1', '2026_12']);
    });

    it('renders a 3-tier Wing Staff org chart structure with valid rank insignia SVGs and no fallbacks', () => {
        const sampleExport = {
            app: 'aircadet-displayboard',
            schema_version: 1,
            type: 'org_charts',
            data: {
                charts: [
                    {
                        name: 'Sample Wing Staff',
                        subtitle: 'Sample Wing HQ',
                        tiers: [
                            {
                                title: 'Wing Command',
                                accent: 'gold',
                                members: [
                                    { rank: 'Wg Cdr', name: 'A. One', role: 'Wing Commander', group: '', photoUrl: '' },
                                    { rank: 'Sqn Ldr', name: 'B. Two', role: 'Deputy Wing Commander', group: '', photoUrl: '' },
                                    { rank: 'WO', name: 'C. Three', role: 'Wing Warrant Officer', group: '', photoUrl: '' }
                                ]
                            },
                            {
                                title: 'Sector Commanders',
                                accent: 'deep-blue',
                                members: [
                                    { rank: 'Sqn Ldr', name: 'S. One', role: 'Sector 1 Commander', group: '', photoUrl: '' },
                                    { rank: 'Sqn Ldr', name: 'S. Two', role: 'Sector 2 Commander', group: '', photoUrl: '' }
                                ]
                            },
                            {
                                title: 'Wing Staff Officers & SMEs',
                                accent: 'light-blue',
                                members: [
                                    { rank: 'Flt Lt', name: 'F. One', role: 'Wing AT Officer', group: '', photoUrl: '' },
                                    { rank: 'Fg Off', name: 'F. Two', role: 'Wing Shooting Officer', group: '', photoUrl: '' },
                                    { rank: 'FS', name: 'F. Three', role: 'Wing Radio Officer', group: '', photoUrl: '' },
                                    { rank: 'CI', name: 'C. Four', role: 'Wing STEM Officer', group: '', photoUrl: '' }
                                ]
                            }
                        ]
                    }
                ]
            }
        };

        const summary = validateAndSummarizeImport(sampleExport, 'org_charts');
        expect(summary.ok).toBe(true);
        expect(summary.meta.chartCount).toBe(1);
        expect(summary.meta.totalTiers).toBe(3);
        expect(summary.meta.totalMembers).toBe(9);

        const chart = { id: 1, ...sampleExport.data.charts[0] };
        const html = buildOrgChartSlideMarkup({ id: 99 }, { orgChartId: 1, title: '' }, [chart], false);
        expect(html).toContain('Sample Wing Staff');
        expect((html.match(/class="org-person-card"/g) || []).length).toBe(9);
        expect((html.match(/class="org-person-insignia"/g) || []).length).toBe(9);
        expect(html).not.toContain('org-person-insignia-fallback');
    });
});
