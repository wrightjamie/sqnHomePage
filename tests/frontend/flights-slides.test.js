import fs from 'fs';
import path from 'path';
import { buildFlightsSlidePages } from '../../js/utils/flights-slides.js';

describe('Flights Slide Renderer', () => {
    const sampleFlights = [
        {
            id: 1,
            name: 'SNCO Team',
            position: 'top',
            accent_color: 'gold',
            ncos: [{ id: 1, rank: 'CWO', display_name: 'D. Drew', role_label: 'Squadron CWO' }],
            cadets: []
        },
        {
            id: 2,
            name: 'Tornado',
            position: 'left',
            accent_color: 'deep-blue',
            ncos: [{ id: 2, rank: 'Sgt', display_name: 'A. Major', role_label: 'Flight Sgt' }],
            cadets: [{ id: 3, rank: 'Cdt', display_name: 'J. Ball-Scroggie', role_label: '' }]
        },
        {
            id: 3,
            name: 'Typhoon',
            position: 'right',
            accent_color: 'light-blue',
            ncos: [{ id: 4, rank: 'Cpl', display_name: 'E. Banks', role_label: 'Flight NCO' }],
            cadets: [{ id: 5, rank: 'Cdt', display_name: 'K. Skalik', role_label: '' }]
        },
        {
            id: 4,
            name: 'Lightning',
            position: 'bottom',
            accent_color: 'red',
            ncos: [{ id: 6, rank: 'Sgt', display_name: 'T. Wright', role_label: 'Training NCO' }],
            cadets: [{ id: 7, rank: 'Cdt', display_name: 'A. Adams', role_label: '' }]
        }
    ];

    it('renders 4-position board with SNCO top, Tornado left, Typhoon right, Lightning bottom', () => {
        const res = buildFlightsSlidePages({ id: 40 }, { title: 'Squadron Flights', layout: 'board', showCounts: true }, sampleFlights, { editMode: false });
        expect(res.skipInPlayback).toBe(false);
        expect(res.pages).toHaveLength(1);
        const html = res.pages[0];
        expect(html).toContain('flight-card--pos-top');
        expect(html).toContain('flight-card--pos-left');
        expect(html).toContain('flight-card--pos-right');
        expect(html).toContain('flight-card--pos-bottom');
        expect(html).toContain('SNCO Team');
        expect(html).toContain('Tornado');
        expect(html).toContain('Typhoon');
        expect(html).toContain('Lightning');
        expect(html).toContain('images/ranks/cwo.svg');
    });

    it('splits flights across separate pages in per_flight mode', () => {
        const res = buildFlightsSlidePages({ id: 41 }, { title: 'Flights', layout: 'per_flight' }, sampleFlights, { editMode: false });
        expect(res.skipInPlayback).toBe(false);
        expect(res.pages).toHaveLength(4);
        expect(res.pages[0]).toContain('SNCO Team');
        expect(res.pages[1]).toContain('Tornado');
        expect(res.pages[2]).toContain('Typhoon');
        expect(res.pages[3]).toContain('Lightning');
        expect(res.pages[1]).toContain('flight-card--full');
    });

    it('skips empty flights slide in playback but shows placeholder in edit mode', () => {
        const playback = buildFlightsSlidePages({ id: 42 }, { title: 'Flights' }, [], { editMode: false });
        expect(playback.skipInPlayback).toBe(true);

        const edit = buildFlightsSlidePages({ id: 42 }, { title: 'Flights' }, [], { editMode: true });
        expect(edit.skipInPlayback).toBe(false);
        expect(edit.pages[0]).toContain('No flights configured yet');
    });

    it('escapes untrusted flight and cadet names and has responsive mobile CSS rules', () => {
        const xssFlights = [{
            id: 9,
            name: '<script>alert(1)</script>',
            position: 'left',
            accent_color: 'invalid',
            ncos: [],
            cadets: [{ id: 10, rank: 'Cdt', display_name: '<img onerror=alert(1)>', role_label: '' }]
        }];
        const res = buildFlightsSlidePages({ id: 43 }, { title: '<b>Flights</b>' }, xssFlights, { editMode: false });
        expect(res.pages[0]).not.toContain('<script>');
        expect(res.pages[0]).toContain('flight-accent--deep-blue');

        const css = fs.readFileSync(path.resolve(process.cwd(), 'css/pages/displayboard-squadron.css'), 'utf8');
        expect(css).toContain('@container flights-slide (max-inline-size: 560px)');
        expect(css).toContain('.flight-card--pos-top');
        expect(css).toContain('.flight-card--pos-bottom');
    });
});
