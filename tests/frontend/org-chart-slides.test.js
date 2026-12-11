import { getOrgRankInsignia, buildOrgChartSlideMarkup } from '../../js/utils/org-chart-slides.js';

describe('Org Chart Slide Utilities & Renderer', () => {
    const sampleCharts = [
        {
            id: 3,
            name: 'Squadron Command & NCOs',
            subtitle: '2459 (Poulton-le-Fylde) Squadron',
            tiers: [
                {
                    title: 'Command',
                    accent: 'gold',
                    members: [
                        { rank: 'Sqn Ldr', name: 'J. Doe', role: 'Officer Commanding', group: '', photoUrl: 'uploads/oc.jpg' }
                    ]
                },
                {
                    title: 'Cadet NCOs',
                    accent: 'deep-blue',
                    members: [
                        { rank: 'FS', name: 'E. Taylor', role: 'Flight Sgt', group: 'Tornado', photoUrl: '' },
                        { rank: 'Cpl', name: 'H. Claesen', role: 'NCO', group: 'Typhoon', photoUrl: '' }
                    ]
                }
            ]
        }
    ];

    it('maps RAFAC adult and cadet ranks to SVG insignia paths and returns null for unknown ranks', () => {
        expect(getOrgRankInsignia('Sqn Ldr')).toBe('images/ranks/sqn_ldr.svg');
        expect(getOrgRankInsignia('Flt Lt')).toBe('images/ranks/flt_lt.svg');
        expect(getOrgRankInsignia('CI')).toBe('images/ranks/ci.svg');
        expect(getOrgRankInsignia('FSgt')).toBe('images/ranks/fsgt.svg');
        expect(getOrgRankInsignia('CWO')).toBe('images/ranks/cwo.svg');
        expect(getOrgRankInsignia('Gp Capt')).toBeNull();
    });

    it('renders tiered hierarchy bands, photo vs SVG fallback, and subgroup clusters', () => {
        const html = buildOrgChartSlideMarkup({ id: 30 }, { orgChartId: 3, title: '' }, sampleCharts, false);
        expect(html).toContain('Squadron Command &amp; NCOs');
        expect(html).toContain('org-tier--primary');
        expect(html).toContain('uploads/oc.jpg');
        expect(html).toContain('images/ranks/fsgt.svg');
        expect(html).toContain('org-subgroups');
        expect(html).toContain('Tornado');
        expect(html).toContain('Typhoon');
    });

    it('escapes untrusted chart names, roles, and photo URLs', () => {
        const xssCharts = [{
            id: 9,
            name: '<script>alert(1)</script>',
            subtitle: '<b>Sub</b>',
            tiers: [{
                title: '<img>',
                accent: 'invalid',
                members: [{ rank: 'Cdt', name: '<b>Bob</b>', role: '<script>x()</script>', group: '', photoUrl: 'javascript:alert(1)' }]
            }]
        }];
        const html = buildOrgChartSlideMarkup({ id: 31 }, { orgChartId: 9 }, xssCharts, false);
        expect(html).not.toContain('<script>');
        expect(html).not.toContain('javascript:alert(1)');
        expect(html).toContain('org-tier--deep-blue');
    });
});
