import fs from 'fs';
import path from 'path';
import {
    subtractMonthsIso,
    balanceItemsIntoPages,
    packRecentCardsIntoGridPages,
    buildAwardsSlidePages
} from '../../js/utils/awards-slides.js';
import { compareCadetSeniority, getBadgeMeta, getCategoryMeta } from '../../js/utils/awards-catalogue.js';

describe('Awards Catalogue & 4 Slide Renderers', () => {
    it('maps official Dashy category/level names to extracted PNG paths', () => {
        const cyber = getBadgeMeta('Cyber', 'Cyber - Silver Award');
        expect(cyber.badgeUrl).toBe('images/badges/cyber/cyber-silver-award.png');
        expect(cyber.tierTheme).toBe('silver');

        const radio = getBadgeMeta('Radio', 'Radio - Communicator (Silver)');
        expect(radio.badgeUrl).toBe('images/badges/radio/radio-communicator-silver.png');

        const qaic = getBadgeMeta('Space', 'Qualified Aerospace Instructors Course');
        expect(qaic.category).toBe('MOI');
        expect(qaic.shortLabel).toBe('QAIC');
        expect(qaic.badgeUrl).toBe('images/badges/moi/qualified-aerospace-instructors-course.png');

        const jl = getBadgeMeta('Leadership', 'Junior Leaders');
        expect(jl.category).toBe('MOI');
        expect(jl.badgeUrl).toBe('images/badges/moi/junior-leaders.png');

        expect(getCategoryMeta('Radio')?.levels.map((l) => l.shortLabel)).toEqual(['Blue', 'Bronze', 'Silver', 'Gold']);
        expect(getCategoryMeta('Aviation')?.levels.map((l) => l.label)).toEqual(['Blue', 'Bronze', 'Silver', 'Gold']);

        expect(getBadgeMeta('Classifications', 'Junior').badgeUrl).toBe('images/badges/classifications/junior.svg');
        expect(getBadgeMeta('Classifications', 'Second Class').badgeUrl).toBe('images/badges/classifications/second-class.svg');
        expect(getBadgeMeta('Classifications', 'First Class').badgeUrl).toBe('images/badges/classifications/first-class.svg');
        expect(getBadgeMeta('Classifications', 'Leading').badgeUrl).toBe('images/badges/classifications/leading.png');
        expect(getBadgeMeta('Classifications', 'Master').badgeUrl).toBe('images/badges/classifications/master.png');
    });

    it('sorts cadets by rank seniority then alphabetically by surname', () => {
        const list = [
            { rank: 'Cdt', display_name: 'A. Banks' },
            { rank: 'CWO', display_name: 'D. Drew' },
            { rank: 'Cpl', display_name: 'T. Horabin' },
            { rank: 'Cpl', display_name: 'H. Claesen' },
            { rank: 'FS', display_name: 'E. Taylor' },
            { rank: 'L/Cpl', display_name: 'Z. Adams' }
        ].sort(compareCadetSeniority);

        expect(list.map((c) => `${c.rank} ${c.display_name}`)).toEqual([
            'CWO D. Drew',
            'FS E. Taylor',
            'Cpl H. Claesen',
            'Cpl T. Horabin',
            'L/Cpl Z. Adams',
            'Cdt A. Banks'
        ]);
    });

    it('balances categories evenly across pages and clamps month subtraction', () => {
        expect(subtractMonthsIso('2026-03-31', 1)).toBe('2026-02-28');
        expect(balanceItemsIntoPages(Array.from({ length: 13 }, (_, i) => i), 6).map((p) => p.length)).toEqual([5, 4, 4]);
        expect(balanceItemsIntoPages(Array.from({ length: 12 }, (_, i) => i), 6).map((p) => p.length)).toEqual([6, 6]);
    });

    it('packs recent award cards into 3x2 grid pages without row overflow', () => {
        const cards = [
            { id: 1, colSpan: 2 },
            { id: 2, colSpan: 2 },
            { id: 3, colSpan: 1 },
            { id: 4, colSpan: 1 },
            { id: 5, colSpan: 1 }
        ];
        // Page 1: row0=[id1(2), id3? no sequential: id1(2) leaves 1 col, id2(2) wraps to row1, id3(1) fills row1] => [1,2,3]; Page 2: [4,5]
        const pages = packRecentCardsIntoGridPages(cards);
        expect(pages.map((p) => p.map((c) => c.id))).toEqual([[1, 2, 3], [4, 5]]);
    });

    it('renders Recent Awards with 17-cadet span-2 card, multi-slide splitting, and auto-skip on 0 matches', () => {
        const awards = [];
        for (let i = 1; i <= 17; i++) {
            awards.push({
                cadet_key: `fa_${i}`,
                rank: 'Cdt',
                display_name: `C. Cadet${i}`,
                category: 'First Aid',
                level: 'Blue',
                awarded_date: '2026-11-16'
            });
        }
        const extraCategories = [
            ['DofE', 'Bronze'],
            ['Space', 'Silver'],
            ['Shooting', 'Blue'],
            ['Fieldcraft', 'Blue'],
            ['Radio', 'Radio - Communicator (Silver)'],
            ['Music', 'Bronze']
        ];
        extraCategories.forEach(([cat, lvl], idx) => {
            awards.push({
                cadet_key: `ex_${idx}`,
                rank: 'Cpl',
                display_name: `A. Holder${idx}`,
                category: cat,
                level: lvl,
                awarded_date: '2026-11-20'
            });
        });

        const recentRes = buildAwardsSlidePages(
            { id: 10 },
            { mode: 'recent', timeline: '3m', title: 'Recent Awards' },
            awards,
            { editMode: false, refDateStr: '2026-12-07' }
        );
        expect(recentRes.skipInPlayback).toBe(false);
        expect(recentRes.pages.length).toBe(2);
        expect(recentRes.pages[0]).not.toContain('awards-page-pill');
        expect(recentRes.pages[0]).not.toContain('Page 1 of 2');
        expect(recentRes.pages.join('\n')).toContain('award-badge-card--span-2');

        const emptyRes = buildAwardsSlidePages(
            { id: 11 },
            { mode: 'recent', timeline: 'since', sinceDate: '2027-01-01', title: 'Empty Window' },
            awards,
            { editMode: false, refDateStr: '2026-12-07' }
        );
        expect(emptyRes.skipInPlayback).toBe(true);
    });

    it('renders Roll of Honour (highest level held), Summary (split across pages), and Individual Spotlight', () => {
        const sampleAwards = [
            { cadet_key: 'c1', rank: 'CWO', display_name: 'D. Drew', category: 'DofE', level: 'Blue', awarded_date: '2023-09-04' },
            { cadet_key: 'c1', rank: 'CWO', display_name: 'D. Drew', category: 'DofE', level: 'Silver', awarded_date: '2025-12-05' },
            { cadet_key: 'c2', rank: 'Cpl', display_name: 'H. Claesen', category: 'DofE', level: 'Bronze', awarded_date: '2026-12-02' },
            { cadet_key: 'c3', rank: 'Cdt', display_name: 'K. Khajuria', category: 'Space', level: 'Silver', awarded_date: '2026-10-20' }
        ];

        const honourRes = buildAwardsSlidePages(
            { id: 12 },
            { mode: 'honour', category: 'DofE', highestOnly: true, title: 'DofE Roll of Honour' },
            sampleAwards,
            { editMode: false, refDateStr: '2026-12-07' }
        );
        expect(honourRes.skipInPlayback).toBe(false);
        expect(honourRes.pages[0]).toContain('D. Drew');
        expect(honourRes.pages[0]).toContain('H. Claesen');
        // D. Drew held Blue and Silver; highestOnly keeps Silver and drops Blue column
        expect(honourRes.pages[0]).toContain('2 Holders');

        const summaryRes = buildAwardsSlidePages(
            { id: 13 },
            { mode: 'summary', timeline: 'all', hideEmptyCategories: false, title: 'Unit Summary' },
            sampleAwards,
            { editMode: false, refDateStr: '2026-12-07' }
        );
        expect(summaryRes.skipInPlayback).toBe(false);
        expect(summaryRes.pages.length).toBe(4); // Dedicated Classifications + 3 pages of 4 PTS cards
        expect(summaryRes.pages[0]).toContain('awards-classifications-showcase');
        expect(summaryRes.pages[0]).toContain('Junior');
        expect(summaryRes.pages[0]).toContain('Master');
        expect(summaryRes.pages[1]).toContain('awards-grid-summary');
        expect(summaryRes.pages[1].match(/<article class="award-summary-card">/g)).toHaveLength(4);
        expect(summaryRes.pages[2].match(/<article class="award-summary-card">/g)).toHaveLength(4);
        expect(summaryRes.pages[3].match(/<article class="award-summary-card">/g)).toHaveLength(4);

        const indivRes = buildAwardsSlidePages(
            { id: 14 },
            {
                mode: 'individual',
                title: 'Congratulations!',
                rank: 'CWO',
                recipient: 'D. Drew',
                category: 'DofE',
                level: 'Silver',
                awardedDate: '2025-12-05',
                imageUrl: 'uploads/sample.jpg',
                focusX: 40,
                focusY: 25
            },
            sampleAwards,
            { editMode: false }
        );
        expect(indivRes.skipInPlayback).toBe(false);
        expect(indivRes.pages).toHaveLength(1);
        expect(indivRes.pages[0]).toContain('images/badges/dofe/silver.png');
        expect(indivRes.pages[0]).toContain('object-position: 40% 25%;');
        expect(indivRes.pages[0]).toContain('CWO');
        expect(indivRes.pages[0]).toContain('D. Drew');
    });

    it('uses container queries, 2x2 summary grid, dedicated classifications showcase, and 2-col portrait rules in displayboard CSS', () => {
        const css = fs.readFileSync(path.resolve(__dirname, '../../css/pages/displayboard-awards.css'), 'utf8')
            + '\n'
            + fs.readFileSync(path.resolve(__dirname, '../../css/pages/index.css'), 'utf8');
        expect(css).toContain('container: awards-slide / inline-size');
        expect(css).toContain('container: summary-card / size');
        expect(css).toContain('grid-auto-rows: minmax(0, 1fr)');
        expect(css).toContain('container-type: inline-size');
        expect(css).toContain('.awards-grid-summary');
        expect(css).toContain('.awards-classifications-showcase');
        expect(css).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
        expect(css).toContain('.prog-duties-grid');
        expect(css).toContain('.award-summary-rows');
        expect(css).not.toContain('.awards-page-pill');
        expect(css).not.toContain('.award-classification-tile--zero');
        expect(css).not.toContain('.award-summary-row--zero');
    });

    it('hides Amateur Radio Foundation, non-Instructor MOI levels, and Civilian/PNTS Aviation levels from catalogue and slides', () => {
        const moiLevels = getCategoryMeta('MOI')?.levels.map((l) => l.label);
        expect(moiLevels).toEqual([
            'Instructor Cadet',
            'Junior Leaders',
            'Qualified Aerospace Instructors Course'
        ]);

        const spaceLevels = getCategoryMeta('Space')?.levels.map((l) => l.label);
        expect(spaceLevels).not.toContain('Qualified Aerospace Instructors Course');

        const leadershipLevels = getCategoryMeta('Leadership')?.levels.map((l) => l.label);
        expect(leadershipLevels).not.toContain('Junior Leaders');

        const radioLevels = getCategoryMeta('Radio')?.levels.map((l) => l.label);
        expect(radioLevels).not.toContain('Amateur Radio Foundation');

        const legacyRows = [
            { cadet_key: 'c1', rank: 'Cpl', display_name: 'A. Alpha', category: 'Radio', level: 'Amateur Radio Foundation', awarded_date: '2026-11-01' },
            { cadet_key: 'c1', rank: 'Cpl', display_name: 'A. Alpha', category: 'MOI', level: 'Presentation Skills', awarded_date: '2026-11-01' },
            { cadet_key: 'c1', rank: 'Cpl', display_name: 'A. Alpha', category: 'MOI', level: 'Methods of Instruction (Training)', awarded_date: '2026-11-01' },
            { cadet_key: 'c1', rank: 'Cpl', display_name: 'A. Alpha', category: 'MOI', level: 'Methods of Instruction (Assessment)', awarded_date: '2026-11-01' },
            { cadet_key: 'c1', rank: 'Cpl', display_name: 'A. Alpha', category: 'Aviation', level: 'Civilian Wings', awarded_date: '2026-11-01' },
            { cadet_key: 'c1', rank: 'Cpl', display_name: 'A. Alpha', category: 'Aviation', level: 'Pilot Navigation Training Scheme', awarded_date: '2026-11-01' },
            { cadet_key: 'c2', rank: 'Sgt', display_name: 'B. Bravo', category: 'MOI', level: 'Instructor Cadet', awarded_date: '2026-11-15' },
            { cadet_key: 'c3', rank: 'FS', display_name: 'C. Charlie', category: 'Space', level: 'Qualified Aerospace Instructors Course', awarded_date: '2026-11-20' },
            { cadet_key: 'c4', rank: 'Cpl', display_name: 'D. Delta', category: 'Leadership', level: 'Junior Leaders', awarded_date: '2026-11-22' }
        ];

        const recentRes = buildAwardsSlidePages(
            { id: 20 },
            { mode: 'recent', timeline: '3m', title: 'Recent' },
            legacyRows,
            { editMode: false, refDateStr: '2026-12-08' }
        );
        expect(recentRes.skipInPlayback).toBe(false);
        expect(recentRes.pages.join('\n')).toContain('Instructor Cadet');
        expect(recentRes.pages.join('\n')).toContain('MOI — QAIC');
        expect(recentRes.pages.join('\n')).toContain('MOI — Junior Leaders');
        expect(recentRes.pages.join('\n')).not.toContain('Amateur Radio Foundation');
        expect(recentRes.pages.join('\n')).not.toContain('Presentation Skills');
        expect(recentRes.pages.join('\n')).not.toContain('Civilian Wings');
        expect(recentRes.pages.join('\n')).not.toContain('Pilot Navigation Training Scheme');

        const honourRes = buildAwardsSlidePages(
            { id: 21 },
            { mode: 'honour', category: 'MOI', title: 'MOI Roll of Honour' },
            legacyRows,
            { editMode: false }
        );
        expect(honourRes.skipInPlayback).toBe(false);
        expect(honourRes.pages[0]).toContain('3 Holders');
        expect(honourRes.pages[0]).toContain('Instructor Cadet');
        expect(honourRes.pages[0]).toContain('Junior Leaders');
        expect(honourRes.pages[0]).toContain('QAIC');
        expect(honourRes.pages[0]).not.toContain('Presentation Skills');

        const summaryRes = buildAwardsSlidePages(
            { id: 22 },
            { mode: 'summary', timeline: 'all', hideEmptyCategories: false, title: 'Summary' },
            legacyRows,
            { editMode: false }
        );
        expect(summaryRes.pages.join('\n')).not.toContain('Amateur Foundation');
        expect(summaryRes.pages.join('\n')).not.toContain('MOI (Training)');
        expect(summaryRes.pages.join('\n')).not.toContain('MOI (Assessment)');
        expect(summaryRes.pages.join('\n')).not.toContain('Presentation Skills');
    });
});
