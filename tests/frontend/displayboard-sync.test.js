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
    syncSlideImageHydration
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
    const displayboardJs = fs.readFileSync(path.join(root, 'js/display-board.js'), 'utf8');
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
        expect(indexCss).toContain('kenBurnsTransform');
        expect(indexCss).not.toContain('kenBurnsPan');
        expect(indexCss).toContain('backdrop-filter: blur(12px);');

        expect(displayboardJs).toContain('data-slide-src=');
        expect(displayboardJs).not.toContain('gallery-slide-bg');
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
});
