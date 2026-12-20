import fs from 'fs';
import path from 'path';
import {
    formatLocalIsoDate,
    parseLocalIsoDate,
    formatProgrammeDateHeading,
    normalizeProgrammeSlideMode,
    createDisplayboardUpdateMonitor,
    buildOrderedProgrammeActivityRows,
    getHydratedSlideIndices,
    syncSlideImageHydration,
    computeSlideMotionTiming,
    computeSlideImageMotion,
    applySlideImageMotion
} from '../../js/utils/displayboard-sync.js';

describe('Display Board Date & Mode Utilities', () => {
    it('formats local dates cleanly without UTC offset drift', () => {
        const d = new Date(2026, 11, 5, 23, 55, 0); // Dec 5, 2026 23:55 local time
        expect(formatLocalIsoDate(d)).toBe('2026-12-05');
    });

    it('parses YYYY-MM-DD in local calendar time and rejects invalid dates', () => {
        const parsed = parseLocalIsoDate('2026-12-07');
        expect(parsed).toBeInstanceOf(Date);
        expect(parsed.getFullYear()).toBe(2026);
        expect(parsed.getMonth()).toBe(11);
        expect(parsed.getDate()).toBe(7);

        expect(parseLocalIsoDate('2026-02-31')).toBeNull();
        expect(parseLocalIsoDate('not-a-date')).toBeNull();
        expect(parseLocalIsoDate(null)).toBeNull();
    });

    it('formats programme date heading for local weekday and falls back cleanly', () => {
        const heading = formatProgrammeDateHeading('2026-12-07', 'en-GB');
        expect(heading).toContain('Monday');
        expect(heading).toContain('December');
        expect(heading).toContain('2026');
        expect(heading).toContain('7');

        expect(formatProgrammeDateHeading('Unknown')).toBe('Unknown');
        expect(formatProgrammeDateHeading('')).toBe('Unknown');
    });

    it('normalizes legacy today and empty modes to next while preserving following and specific', () => {
        expect(normalizeProgrammeSlideMode('today')).toBe('next');
        expect(normalizeProgrammeSlideMode('')).toBe('next');
        expect(normalizeProgrammeSlideMode(null)).toBe('next');
        expect(normalizeProgrammeSlideMode(undefined)).toBe('next');
        expect(normalizeProgrammeSlideMode('next')).toBe('next');
        expect(normalizeProgrammeSlideMode('following')).toBe('following');
        expect(normalizeProgrammeSlideMode('specific')).toBe('specific');
    });
});

describe('createDisplayboardUpdateMonitor', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('does not refresh when checkNow matches recorded baseline', async () => {
        const fetchUpdatesFn = jest.fn().mockResolvedValue({
            last_updated: 1700000001000,
            server_date: '2026-12-05'
        });
        const onContentUpdated = jest.fn();
        const onDayRolledOver = jest.fn();

        const monitor = createDisplayboardUpdateMonitor({
            fetchUpdatesFn,
            onContentUpdated,
            onDayRolledOver,
            getLocalDateFn: () => '2026-12-05'
        });

        monitor.recordBaseline({
            lastUpdated: 1700000001000,
            serverDate: '2026-12-05',
            localDate: '2026-12-05'
        });

        const res = await monitor.checkNow();
        expect(res).toEqual({ refreshed: null });
        expect(onContentUpdated).not.toHaveBeenCalled();
        expect(onDayRolledOver).not.toHaveBeenCalled();
    });

    it('triggers onContentUpdated when last_updated advances and updates baseline', async () => {
        const fetchUpdatesFn = jest.fn()
            .mockResolvedValueOnce({ last_updated: 2000, server_date: '2026-12-05' })
            .mockResolvedValueOnce({ last_updated: 2000, server_date: '2026-12-05' });
        const onContentUpdated = jest.fn().mockResolvedValue(undefined);
        const onDayRolledOver = jest.fn();

        const monitor = createDisplayboardUpdateMonitor({
            fetchUpdatesFn,
            onContentUpdated,
            onDayRolledOver,
            getLocalDateFn: () => '2026-12-05'
        });
        monitor.recordBaseline({ lastUpdated: 1000, serverDate: '2026-12-05', localDate: '2026-12-05' });

        const first = await monitor.checkNow();
        expect(first).toEqual({ refreshed: 'content' });
        expect(onContentUpdated).toHaveBeenCalledTimes(1);
        expect(onDayRolledOver).not.toHaveBeenCalled();

        const second = await monitor.checkNow();
        expect(second).toEqual({ refreshed: null });
        expect(onContentUpdated).toHaveBeenCalledTimes(1);
    });

    it('triggers onDayRolledOver when server_date or local date rolls past midnight without DB edits', async () => {
        let localDate = '2026-12-05';
        const fetchUpdatesFn = jest.fn()
            .mockResolvedValueOnce({ last_updated: 1000, server_date: '2026-12-06' })
            .mockResolvedValueOnce({ last_updated: 1000, server_date: '2026-12-06' });
        const onContentUpdated = jest.fn();
        const onDayRolledOver = jest.fn().mockResolvedValue(undefined);

        const monitor = createDisplayboardUpdateMonitor({
            fetchUpdatesFn,
            onContentUpdated,
            onDayRolledOver,
            getLocalDateFn: () => localDate
        });
        monitor.recordBaseline({ lastUpdated: 1000, serverDate: '2026-12-05', localDate: '2026-12-05' });

        const serverRoll = await monitor.checkNow();
        expect(serverRoll).toEqual({ refreshed: 'day_rollover' });
        expect(onDayRolledOver).toHaveBeenCalledTimes(1);
        expect(onContentUpdated).not.toHaveBeenCalled();

        // Now local midnight rolls independently on client
        localDate = '2026-12-07';
        const localRoll = await monitor.checkNow();
        expect(localRoll).toEqual({ refreshed: 'day_rollover' });
        expect(onDayRolledOver).toHaveBeenCalledTimes(2);
    });

    it('triggers onAssetVersionChanged ahead of onContentUpdated when asset_version changes', async () => {
        const fetchUpdatesFn = jest.fn()
            .mockResolvedValueOnce({ last_updated: 1000, server_date: '2026-12-05', asset_version: 'abc123def456' })
            .mockResolvedValueOnce({ last_updated: 2000, server_date: '2026-12-05', asset_version: 'fedcba654321' });
        const onAssetVersionChanged = jest.fn().mockResolvedValue(undefined);
        const onContentUpdated = jest.fn().mockResolvedValue(undefined);

        const monitor = createDisplayboardUpdateMonitor({
            fetchUpdatesFn,
            onAssetVersionChanged,
            onContentUpdated,
            getLocalDateFn: () => '2026-12-05'
        });
        monitor.recordBaseline({
            lastUpdated: 1000,
            serverDate: '2026-12-05',
            localDate: '2026-12-05',
            assetVersion: 'abc123def456'
        });

        expect(await monitor.checkNow()).toEqual({ refreshed: null });
        expect(onAssetVersionChanged).not.toHaveBeenCalled();

        expect(await monitor.checkNow()).toEqual({ refreshed: 'page_reload' });
        expect(onAssetVersionChanged).toHaveBeenCalledTimes(1);
        expect(onContentUpdated).not.toHaveBeenCalled();
    });

    it('defers refreshes when shouldDeferFn is true without losing pending updates', async () => {
        let deferred = true;
        const fetchUpdatesFn = jest.fn().mockResolvedValue({ last_updated: 2000, server_date: '2026-12-05' });
        const onContentUpdated = jest.fn().mockResolvedValue(undefined);

        const monitor = createDisplayboardUpdateMonitor({
            fetchUpdatesFn,
            onContentUpdated,
            shouldDeferFn: () => deferred,
            getLocalDateFn: () => '2026-12-05'
        });
        monitor.recordBaseline({ lastUpdated: 1000, serverDate: '2026-12-05', localDate: '2026-12-05' });

        // Deferred before fetch
        expect(await monitor.checkNow()).toEqual({ deferred: true });
        expect(fetchUpdatesFn).not.toHaveBeenCalled();
        expect(onContentUpdated).not.toHaveBeenCalled();

        // Unblock, then re-defer mid-flight so fetch runs but baseline must NOT advance
        deferred = false;
        const fetchDuringInteraction = jest.fn()
            .mockImplementationOnce(async () => {
                deferred = true;
                return { last_updated: 2000, server_date: '2026-12-05' };
            })
            .mockResolvedValueOnce({ last_updated: 2000, server_date: '2026-12-05' });
        const midFlightMonitor = createDisplayboardUpdateMonitor({
            fetchUpdatesFn: fetchDuringInteraction,
            onContentUpdated,
            shouldDeferFn: () => deferred,
            getLocalDateFn: () => '2026-12-05'
        });
        midFlightMonitor.recordBaseline({ lastUpdated: 1000, serverDate: '2026-12-05', localDate: '2026-12-05' });

        expect(await midFlightMonitor.checkNow()).toEqual({ deferred: true });
        expect(onContentUpdated).not.toHaveBeenCalled();

        // Interaction finishes -> next check applies pending update
        deferred = false;
        expect(await midFlightMonitor.checkNow()).toEqual({ refreshed: 'content' });
        expect(onContentUpdated).toHaveBeenCalledTimes(1);
    });

    it('handles network errors quietly without throwing or wedging future checks', async () => {
        const fetchUpdatesFn = jest.fn()
            .mockRejectedValueOnce(new Error('Network down'))
            .mockResolvedValueOnce({ last_updated: 2000, server_date: '2026-12-05' });
        const onContentUpdated = jest.fn().mockResolvedValue(undefined);

        const monitor = createDisplayboardUpdateMonitor({
            fetchUpdatesFn,
            onContentUpdated,
            getLocalDateFn: () => '2026-12-05'
        });
        monitor.recordBaseline({ lastUpdated: 1000, serverDate: '2026-12-05', localDate: '2026-12-05' });

        expect(await monitor.checkNow()).toEqual({ error: true });
        expect(onContentUpdated).not.toHaveBeenCalled();

        expect(await monitor.checkNow()).toEqual({ refreshed: 'content' });
        expect(onContentUpdated).toHaveBeenCalledTimes(1);
    });

    it('wires and cleans up polling interval, visibilitychange, and online listeners via start/stop', async () => {
        const fetchUpdatesFn = jest.fn().mockResolvedValue({ last_updated: 1000, server_date: '2026-12-05' });
        const monitor = createDisplayboardUpdateMonitor({
            fetchUpdatesFn,
            pollIntervalMs: 60000,
            getLocalDateFn: () => '2026-12-05',
            doc: document,
            win: window
        });
        monitor.recordBaseline({ lastUpdated: 1000, serverDate: '2026-12-05', localDate: '2026-12-05' });

        monitor.start();
        jest.advanceTimersByTime(60000);
        await Promise.resolve();
        expect(fetchUpdatesFn).toHaveBeenCalledTimes(1);

        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
        expect(fetchUpdatesFn).toHaveBeenCalledTimes(2);

        window.dispatchEvent(new Event('online'));
        await Promise.resolve();
        expect(fetchUpdatesFn).toHaveBeenCalledTimes(3);

        monitor.stop();
        jest.advanceTimersByTime(120000);
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('online'));
        await Promise.resolve();
        expect(fetchUpdatesFn).toHaveBeenCalledTimes(3);
    });
});

describe('Display Board Source Contracts', () => {
    const root = path.resolve(__dirname, '../..');
    const displayboardPhp = fs.readFileSync(path.join(root, 'pages/displayboard.php'), 'utf8');
    const displayboardJs = fs.readFileSync(path.join(root, 'js/display-board.js'), 'utf8')
        + '\n'
        + fs.readFileSync(path.join(root, 'js/displayboard/slides/image-slide.js'), 'utf8')
        + '\n'
        + fs.readFileSync(path.join(root, 'js/displayboard/slides/qr-slide.js'), 'utf8')
        + '\n'
        + fs.readFileSync(path.join(root, 'js/displayboard/slides/programme-slide.js'), 'utf8');
    const indexCss = fs.readFileSync(path.join(root, 'css/pages/index.css'), 'utf8');

    it('uses native prog-settings-dialog, check_updates polling, and clean revert call without hex in kiosk CSS', () => {
        expect(displayboardPhp).toContain('id="prog-settings-dialog"');
        expect(displayboardJs).toContain('api/slides.php?action=check_updates');
        expect(displayboardJs).not.toContain('window.loadProgrammeSlidesData');

        const kioskSection = indexCss.slice(indexCss.indexOf('/* Kiosk (slideshow-only) mode */'));
        expect(kioskSection).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    });

    it('uses active-only GPU transform animation, hides inactive slides, hydrates via data-slide-src, and keeps blur intact', () => {
        expect(indexCss).toContain('visibility: hidden;');
        expect(indexCss).toContain('.slide.active .slide-image-frame img');
        expect(indexCss).toContain('.slide.leaving .slide-image-frame img');
        expect(indexCss).toContain('kenBurnsTransform');
        expect(indexCss).toContain('slideImageTranslateX');
        expect(indexCss).toContain('slideImageTranslateY');
        expect(indexCss).toContain('--slide-image-min-fill: 0.8;');
        expect(indexCss).toContain('slideshow-paused');
        expect(indexCss).not.toContain('kenBurnsPan');
        expect(indexCss).not.toContain('max-height: 35vh');
        expect(indexCss).not.toContain('max-height: 75vh');
        expect(indexCss).toContain('backdrop-filter: blur(12px);');

        expect(displayboardJs).toContain('data-slide-src=');
        expect(displayboardJs).toContain('markSlideLeaving');
        expect(displayboardJs).toContain('syncAllSlideImageMotions');
        expect(displayboardJs).toContain('prog-card-topbar');
        expect(displayboardJs).toContain('prog-uniform-inline');
        expect(displayboardJs).toContain('prog-act-instructor');
        expect(displayboardJs).not.toContain('gallery-slide-bg');
        expect(displayboardJs.indexOf('prog-notes-card')).toBeGreaterThan(displayboardJs.indexOf('prog-table-wrapper'));
        expect(indexCss).toContain('grid-template-columns: minmax(0, 1fr);');
    });

    it('renders large responsive QR codes using RAF blue palette CSS tokens and svg-viewbox', () => {
        const coreCss = fs.readFileSync(path.join(root, 'css/core.css'), 'utf8');
        const componentsCss = fs.readFileSync(path.join(root, 'css/components.css'), 'utf8');

        expect(coreCss).toContain('--qr-fg: var(--raf-logo-2);');
        expect(coreCss).toContain('--qr-bg:');
        expect(coreCss).toContain('--qr-border: var(--raf-nav-2);');

        expect(componentsCss).toContain('.qr-svg-wrapper');
        expect(componentsCss).toContain('max-width:');
        expect(componentsCss).toContain('max-height:');

        expect(displayboardJs).toContain("qr.svg({ container: 'svg-viewbox' })");
        expect(displayboardJs).toContain("color: 'var(--qr-fg)'");
        expect(displayboardJs).toContain("background: 'var(--qr-bg)'");
        expect(displayboardJs).not.toContain('--text-light');
    });
});

describe('buildOrderedProgrammeActivityRows', () => {
    const standardOrder = ['Junior', 'First Class', 'Leading', 'Senior / Master'];

    it('sorts out-of-order and merged/split activities into configured classification order', () => {
        const activities = [
            { classifications: ['Senior / Master'], activity_type: 'Project', name: 'Leadership', instructor: 'WO Wright' },
            { classifications: ['Junior'], activity_type: 'Academic', name: 'Airmanship', instructor: 'Sgt Smith' },
            { classifications: ['Leading', 'First Class'], activity_type: 'Outdoor', name: 'Fieldcraft', instructor: 'FS Drew' }
        ];

        const rows = buildOrderedProgrammeActivityRows(activities, standardOrder);
        expect(rows.map(r => r.classification)).toEqual([
            'Junior',
            'First Class',
            'Leading',
            'Senior / Master'
        ]);
        expect(rows[1].name).toBe('Fieldcraft');
        expect(rows[2].name).toBe('Fieldcraft');
    });

    it('respects custom reordered classifications from admin settings', () => {
        const customOrder = ['Senior / Master', 'Leading', 'First Class', 'Junior'];
        const activities = [
            { classifications: ['Junior'], activity_type: 'Academic', name: 'Drill', instructor: 'Cpl A' },
            { classifications: ['Senior / Master'], activity_type: 'Project', name: 'MOI', instructor: 'WO B' }
        ];

        const rows = buildOrderedProgrammeActivityRows(activities, customOrder);
        expect(rows.map(r => r.classification)).toEqual(['Senior / Master', 'Junior']);
    });

    it('skips blank activities and returns empty array when none have content', () => {
        const activities = [
            { classifications: ['Junior'], activity_type: 'Academic', name: '', instructor: '' },
            { classifications: ['First Class'], activity_type: '', name: '', instructor: '' }
        ];

        expect(buildOrderedProgrammeActivityRows(activities, standardOrder)).toEqual([]);
        expect(buildOrderedProgrammeActivityRows(null, standardOrder)).toEqual([]);
    });

    it('places All first and preserves unknown legacy classifications stably at the end', () => {
        const activities = [
            { classifications: ['Legacy Staff'], activity_type: '', name: 'Admin', instructor: 'Flt Lt X' },
            { classifications: ['Senior / Master'], activity_type: 'Project', name: 'Flight Sim', instructor: 'WO Y' },
            { classifications: [], activity_type: 'Academic', name: 'CO Parade', instructor: 'Sqn Ldr Z' },
            { classifications: ['Old Cadet'], activity_type: '', name: 'Extra', instructor: 'CI W' }
        ];

        const rows = buildOrderedProgrammeActivityRows(activities, standardOrder);
        expect(rows.map(r => r.classification)).toEqual([
            'All',
            'Senior / Master',
            'Legacy Staff',
            'Old Cadet'
        ]);
    });
});

describe('Slide Image Hydration Window', () => {
    it('computes wrapped hydrated indices for empty, small, and larger slide sets', () => {
        expect(Array.from(getHydratedSlideIndices(0, 0, 1))).toEqual([]);
        expect(Array.from(getHydratedSlideIndices(2, 0, 1)).sort()).toEqual([0, 1]);
        expect(Array.from(getHydratedSlideIndices(3, 1, 1)).sort()).toEqual([0, 1, 2]);
        expect(Array.from(getHydratedSlideIndices(6, 0, 1)).sort()).toEqual([0, 1, 5]);
        expect(Array.from(getHydratedSlideIndices(6, 5, 1)).sort()).toEqual([0, 4, 5]);
    });

    it('hydrates active and neighbor slides, pre-decodes neighbors, and unloads distant slides', () => {
        document.body.innerHTML = `
            <div id="slide-viewer">
                ${[0, 1, 2, 3, 4, 5].map(i => `
                    <div class="slide" id="slide-${i}">
                        <img data-slide-src="uploads/img-${i}.jpg" alt="Slide ${i}">
                    </div>
                `).join('')}
            </div>
        `;
        const viewer = document.getElementById('slide-viewer');
        const imgs = Array.from(viewer.querySelectorAll('img'));
        const decodeMocks = imgs.map((img) => {
            const fn = jest.fn().mockResolvedValue(undefined);
            img.decode = fn;
            return fn;
        });

        // Activate index 0 -> hydrates [5, 0, 1], leaves [2, 3, 4] unloaded
        syncSlideImageHydration(viewer, 0, 1);

        expect(imgs[0].getAttribute('src')).toBe('uploads/img-0.jpg');
        expect(imgs[0].getAttribute('fetchpriority')).toBe('high');
        expect(imgs[0].getAttribute('decoding')).toBe('async');
        expect(decodeMocks[0]).not.toHaveBeenCalled();

        expect(imgs[1].getAttribute('src')).toBe('uploads/img-1.jpg');
        expect(imgs[1].getAttribute('fetchpriority')).toBe('low');
        expect(decodeMocks[1]).toHaveBeenCalledTimes(1);

        expect(imgs[5].getAttribute('src')).toBe('uploads/img-5.jpg');
        expect(imgs[5].getAttribute('fetchpriority')).toBe('low');
        expect(decodeMocks[5]).toHaveBeenCalledTimes(1);

        for (const distant of [2, 3, 4]) {
            expect(imgs[distant].hasAttribute('src')).toBe(false);
            expect(decodeMocks[distant]).not.toHaveBeenCalled();
        }

        // Advance to index 1 -> keeps outgoing 0 hydrated, loads 2, unloads 5
        syncSlideImageHydration(viewer, 1, 1);

        expect(imgs[0].getAttribute('src')).toBe('uploads/img-0.jpg');
        expect(imgs[0].getAttribute('fetchpriority')).toBe('low');
        expect(imgs[1].getAttribute('src')).toBe('uploads/img-1.jpg');
        expect(imgs[1].getAttribute('fetchpriority')).toBe('high');
        expect(imgs[2].getAttribute('src')).toBe('uploads/img-2.jpg');
        expect(imgs[2].getAttribute('fetchpriority')).toBe('low');
        expect(decodeMocks[2]).toHaveBeenCalledTimes(1);
        expect(imgs[5].hasAttribute('src')).toBe(false);
    });

    it('keeps 80-100% fitting images in zoom mode and scrolls wider/taller images from the 80% floor', () => {
        // Slightly wider image fitting within 80-100% height (1920x1080 in 1600x950 => fitH=900, 94.74%)
        const fitWide = computeSlideImageMotion({
            naturalWidth: 1920,
            naturalHeight: 1080,
            frameWidth: 1600,
            frameHeight: 950
        });
        expect(fitWide.mode).toBe('zoom');
        expect(fitWide.frameWidthPct).toBe(100);
        expect(fitWide.frameHeightPct).toBeCloseTo(94.74, 2);
        expect(fitWide.durationSec).toBe(9);

        // Slightly taller image fitting within 80-100% width (1500x1000 in 1600x900 => fitW=1350, 84.38%)
        const fitTall = computeSlideImageMotion({
            naturalWidth: 1500,
            naturalHeight: 1000,
            frameWidth: 1600,
            frameHeight: 900
        });
        expect(fitTall.mode).toBe('zoom');
        expect(fitTall.frameWidthPct).toBeCloseTo(84.38, 2);
        expect(fitTall.frameHeightPct).toBe(100);

        // Wide 16:9 image on portrait 600x900 => clamped to 80% height (720px), renderedW=1280, overflow=680
        const wideLeft = computeSlideImageMotion({
            naturalWidth: 1920,
            naturalHeight: 1080,
            frameWidth: 600,
            frameHeight: 900,
            focusX: 25,
            focusY: 50
        });
        expect(wideLeft.mode).toBe('pan-x');
        expect(wideLeft.frameWidthPct).toBe(100);
        expect(wideLeft.frameHeightPct).toBe(80);
        expect(wideLeft.startX).toBe(0);
        expect(wideLeft.endX).toBeCloseTo(-680, 1);
        expect(wideLeft.restX).toBeCloseTo(-170, 1);
        expect(wideLeft.durationSec).toBe(9);
        expect(wideLeft.durationSec).toBeLessThan(10);

        // focusX > 50 starts on right-focused side (-overflowX) and pans back to 0
        const wideRight = computeSlideImageMotion({
            naturalWidth: 1920,
            naturalHeight: 1080,
            frameWidth: 600,
            frameHeight: 900,
            focusX: 80,
            focusY: 50
        });
        expect(wideRight.mode).toBe('pan-x');
        expect(wideRight.startX).toBeCloseTo(-680, 1);
        expect(wideRight.endX).toBe(0);
        expect(wideRight.restX).toBeCloseTo(-544, 1);

        // Tall 9:16 image on landscape 1600x900 => clamped to 80% width (1280px), renderedH=2275.56, overflow=1375.56
        const tall = computeSlideImageMotion({
            naturalWidth: 900,
            naturalHeight: 1600,
            frameWidth: 1600,
            frameHeight: 900,
            focusX: 50,
            focusY: 60
        });
        expect(tall.mode).toBe('pan-y');
        expect(tall.frameWidthPct).toBe(80);
        expect(tall.frameHeightPct).toBe(100);
        expect(tall.startY).toBeCloseTo(-1375.56, 1);
        expect(tall.endY).toBe(0);

        // Configurable minFillRatio (0.75) lets a 4:3 image inside 1600x900 stay in zoom mode
        const customThreshold = computeSlideImageMotion({
            naturalWidth: 1600,
            naturalHeight: 1200,
            frameWidth: 1600,
            frameHeight: 900,
            minFillRatio: 0.75
        });
        expect(customThreshold.mode).toBe('zoom');
        expect(customThreshold.frameWidthPct).toBe(75);
        expect(customThreshold.frameHeightPct).toBe(100);

        // Zero/invalid dimensions fall back safely to zoom at 100% x 100%
        const invalid = computeSlideImageMotion({ naturalWidth: 0, naturalHeight: 100, frameWidth: 500, frameHeight: 500 });
        expect(invalid.mode).toBe('zoom');
        expect(invalid.frameWidthPct).toBe(100);
        expect(invalid.frameHeightPct).toBe(100);

        // Motion timing finishes strictly before slideDurationSec across all speeds
        for (const slideSec of [1, 5, 10, 15]) {
            const { delaySec, durationSec } = computeSlideMotionTiming(slideSec);
            expect(delaySec).toBeGreaterThan(0);
            expect(durationSec).toBeGreaterThanOrEqual(0.5);
            expect(delaySec + durationSec).toBeLessThan(slideSec);
        }
    });

    it('applies frame fill percentages and CSS pan properties without compound-shrinking on resync', () => {
        document.body.innerHTML = `
            <div id="slide-viewer">
                <div class="slide active" id="slide-0">
                    <div class="slide-image-container">
                        <div class="slide-image-frame">
                            <img data-slide-src="uploads/wide.jpg" data-focus-x="30" data-focus-y="50" alt="Wide">
                        </div>
                    </div>
                </div>
                <div class="slide" id="slide-1">
                    <div class="slide-image-container">
                        <div class="slide-image-frame">
                            <img data-slide-src="uploads/b.jpg" alt="B">
                        </div>
                    </div>
                </div>
                <div class="slide leaving" id="slide-2">
                    <div class="slide-image-container">
                        <div class="slide-image-frame">
                            <img data-slide-src="uploads/leaving.jpg" src="uploads/leaving.jpg" alt="Leaving">
                        </div>
                    </div>
                </div>
            </div>
        `;
        const viewer = document.getElementById('slide-viewer');
        const container0 = viewer.querySelector('#slide-0 .slide-image-container');
        const frame0 = container0.querySelector('.slide-image-frame');
        const img0 = frame0.querySelector('img');
        const img2 = viewer.querySelector('#slide-2 img');

        // 2:1 image inside 500x900 container => 80% height = 720px, renderedW = 1440, overflow = 940
        Object.defineProperty(container0, 'clientWidth', { configurable: true, value: 500 });
        Object.defineProperty(container0, 'clientHeight', { configurable: true, value: 900 });
        Object.defineProperty(frame0, 'clientWidth', { configurable: true, value: 500 });
        Object.defineProperty(frame0, 'clientHeight', { configurable: true, value: 720 });
        Object.defineProperty(img0, 'complete', { configurable: true, value: true });
        Object.defineProperty(img0, 'naturalWidth', { configurable: true, value: 1600 });
        Object.defineProperty(img0, 'naturalHeight', { configurable: true, value: 800 });

        syncSlideImageHydration(viewer, 0, 1);

        expect(frame0.style.getPropertyValue('--frame-width')).toBe('100.00%');
        expect(frame0.style.getPropertyValue('--frame-height')).toBe('80.00%');
        expect(img0.dataset.motion).toBe('pan-x');
        expect(img0.style.getPropertyValue('--pan-start-x')).toBe('0.0px');
        expect(img0.style.getPropertyValue('--pan-end-x')).toBe('-940.0px');
        expect(img0.style.getPropertyValue('--pan-rest-x')).toBe('-282.0px');
        // Leaving slide keeps its src even though it is outside active radius
        expect(img2.getAttribute('src')).toBe('uploads/leaving.jpg');

        // Repeated calls still read container0 (500x900) rather than frame0 (500x720)
        const applied = applySlideImageMotion(img0);
        expect(applied?.mode).toBe('pan-x');
        expect(applied?.endX).toBeCloseTo(-940, 1);
    });
});
