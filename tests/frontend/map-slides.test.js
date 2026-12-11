import {
    DEFAULT_MAP_CENTRE,
    selectSlideLocations,
    computeBoundsFromLocations,
    buildMapSlideMarkup,
    mountMapSlide,
    destroyAllMapInstances
} from '../../js/utils/map-slides.js';

describe('Area Map Slide Utilities & Renderer', () => {
    const sampleLocations = [
        {
            id: 1,
            name: '2459 (Poulton-le-Fylde) Sqn',
            short_label: '2459',
            category: 'Squadron',
            latitude: 53.845,
            longitude: -2.99,
            logo_url: 'uploads/2459.png',
            is_home: 1,
            description: '<h2>Parade Nights</h2><p>Mon &amp; Thu <strong>19:00</strong></p>'
        },
        {
            id: 2,
            name: 'RAF Cosford',
            short_label: 'Cosford',
            category: 'RAF Station',
            latitude: 52.64,
            longitude: -2.305,
            logo_url: '',
            is_home: 0,
            description: ''
        }
    ];

    afterEach(() => {
        destroyAllMapInstances();
        document.body.innerHTML = '';
    });

    it('filters selected locations or returns all when locationIds is empty', () => {
        expect(selectSlideLocations(sampleLocations, [])).toHaveLength(2);
        expect(selectSlideLocations(sampleLocations, [2]).map((l) => l.id)).toEqual([2]);
    });

    it('computes padded bounding boxes for single and multiple locations', () => {
        const single = computeBoundsFromLocations([sampleLocations[0]]);
        expect(single.north).toBeGreaterThan(53.845);
        expect(single.south).toBeLessThan(53.845);
        expect(single.east).toBeGreaterThan(-2.99);
        expect(single.west).toBeLessThan(-2.99);

        const multi = computeBoundsFromLocations(sampleLocations);
        expect(multi.north).toBeGreaterThan(53.845);
        expect(multi.south).toBeLessThan(52.64);
        expect(multi.east).toBeGreaterThan(-2.305);
        expect(multi.west).toBeLessThan(-2.99);
    });

    it('renders a featured location card only when a single location with description is selected', () => {
        const multiHtml = buildMapSlideMarkup({ id: 10 }, { title: 'Local Squadrons', locationIds: [1, 2] }, sampleLocations, false);
        expect(multiHtml).toContain('Local Squadrons');
        expect(multiHtml).not.toContain('map-featured-card');

        const singleHtml = buildMapSlideMarkup({ id: 11 }, { title: 'Home HQ', locationIds: [1], showFeaturedCard: true }, sampleLocations, false);
        expect(singleHtml).toContain('map-featured-card');
        expect(singleHtml).toContain('2459 (Poulton-le-Fylde) Sqn');
        expect(singleHtml).toContain('<h2>Parade Nights</h2>');
    });

    it('escapes untrusted location names and titles in slide markup', () => {
        const xssLocs = [{
            id: 9,
            name: '<script>alert(1)</script>',
            short_label: '<img onerror=alert(1)>',
            category: 'Other',
            latitude: 52.0,
            longitude: -1.0,
            logo_url: 'javascript:alert(1)',
            is_home: 0,
            description: ''
        }];
        const html = buildMapSlideMarkup({ id: 12 }, { title: '<b>Map</b>', locationIds: [9] }, xssLocs, false);
        expect(html).not.toContain('<script>');
        expect(html).not.toContain('<b>Map</b>');
        expect(html).toContain('&lt;b&gt;Map&lt;/b&gt;');
    });

    it('mounts display-locked Leaflet map with clickable markers and cleans up cleanly', () => {
        document.body.innerHTML = `<div class="slide" id="slide-55">${buildMapSlideMarkup({ id: 55 }, { title: 'Area Map', centre: DEFAULT_MAP_CENTRE, zoom: 7 }, sampleLocations, false)}</div>`;
        const slideEl = document.getElementById('slide-55');

        const addedLayers = [];
        const createdMarkers = [];
        const mockMap = {
            fitBounds: jest.fn(),
            setView: jest.fn(),
            invalidateSize: jest.fn(),
            remove: jest.fn()
        };
        const mockL = {
            map: jest.fn(() => mockMap),
            tileLayer: jest.fn(() => ({
                on: jest.fn(),
                addTo: jest.fn((m) => addedLayers.push(m))
            })),
            divIcon: jest.fn((opts) => opts),
            marker: jest.fn((coords, opts) => {
                const m = {
                    coords,
                    opts,
                    handlers: {},
                    addTo: jest.fn(() => m),
                    on: jest.fn((evt, cb) => { m.handlers[evt] = cb; })
                };
                createdMarkers.push(m);
                return m;
            })
        };

        const onMarkerClick = jest.fn();
        mountMapSlide(slideEl, { id: 55 }, { title: 'Area Map', locationIds: [1, 2], autoFit: true }, sampleLocations, {
            leafletLib: mockL,
            onMarkerClick
        });

        expect(mockL.map).toHaveBeenCalledTimes(1);
        expect(mockL.map.mock.calls[0][1]).toMatchObject({
            dragging: false,
            scrollWheelZoom: false,
            zoomControl: false
        });
        expect(createdMarkers).toHaveLength(2);
        expect(mockMap.fitBounds).toHaveBeenCalled();

        createdMarkers[0].handlers.click();
        expect(onMarkerClick).toHaveBeenCalledWith(sampleLocations[0]);

        destroyAllMapInstances();
        expect(mockMap.remove).toHaveBeenCalledTimes(1);
    });
});
