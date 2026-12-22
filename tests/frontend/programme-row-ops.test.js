import fs from 'fs';
import path from 'path';

const flushPromises = () => new Promise(resolve => {
    Promise.resolve().then(() => Promise.resolve().then(() => Promise.resolve().then(resolve)));
});

function buildProgrammeDom() {
    document.body.innerHTML = `
        <table>
            <thead>
                <tr>
                    <th id="classifications-header"></th>
                </tr>
                <tr id="classifications-subheader"></tr>
            </thead>
            <tbody id="prog-body"></tbody>
        </table>
        <button id="btn-prev-month"><span id="lbl-prev-month"></span></button>
        <button id="btn-next-month"><span id="lbl-next-month"></span></button>
        <h1 id="month-title"></h1>
        <button id="btn-toggle-edit"></button>
        <div id="month-notes-container"></div>
        <div id="activity-popover"></div>
        <div id="uniform-popover"></div>
        <div id="notes-popover"></div>
        <div id="duty-popover"></div>
        <div id="unif-grid"></div>
        <div id="act-type"></div>
        <select id="act-instructor"></select>
    `;
}

function createDragEvent(type) {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    ev.dataTransfer = {
        effectAllowed: '',
        dropEffect: '',
        setData: jest.fn()
    };
    return ev;
}

describe('programme.js row copy, swap/move, and clear preserve duties', () => {
    let mockApiFetch;
    let mayData;

    beforeEach(async () => {
        jest.resetModules();
        jest.useFakeTimers();
        buildProgrammeDom();

        window.history.replaceState({}, '', '/index.php?page=programme&year=2026&month=5');
        window.HasEditProgramme = true;
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1200 });

        mayData = {
            month_comments: [],
            parade_nights: [
                {
                    date: '2026-05-04',
                    uniform: 'Greens',
                    notes: ['Bring boots'],
                    activities: [
                        { classifications: ['First Class'], activity_type: 'Drill', name: 'Foot Drill', instructor: 'Sgt A' },
                        { classifications: ['Leading'], activity_type: 'PT', name: 'Circuits', instructor: 'CI B' }
                    ],
                    duty_nco: 'FS Source',
                    duty_cadet: 'Cdt Source'
                },
                {
                    date: '2026-05-11',
                    uniform: 'Blues',
                    notes: ['Parade night'],
                    activities: [
                        { classifications: ['First Class'], activity_type: 'Theory', name: 'Airmanship', instructor: 'Fg Off C' },
                        { classifications: ['Leading'], activity_type: 'Theory', name: 'Nav', instructor: 'Plt Off D' }
                    ],
                    duty_nco: 'Sgt Target',
                    duty_cadet: 'Cdt Target'
                }
            ]
        };

        mockApiFetch = jest.fn(async (url) => {
            if (url === 'api/programme.php?action=config') {
                return {
                    parade_nights: ['Monday'],
                    classifications: ['First Class', 'Leading'],
                    uniforms: [],
                    activity_types: [],
                    staff: []
                };
            }
            if (url === 'api/programme.php?action=month&year=2026&month=5') {
                return mayData;
            }
            if (url.startsWith('api/programme.php?action=month')) {
                return { month_comments: [], parade_nights: [] };
            }
            return { success: true };
        });

        jest.doMock('../../js/api.js', () => ({ apiFetch: mockApiFetch }));
        jest.doMock('../../js/components/Toast.js', () => ({ Toast: { show: jest.fn() } }));
        jest.doMock('../../js/auth.js', () => ({ Auth: {} }));

        require('../../js/programme.js');
        document.dispatchEvent(new Event('DOMContentLoaded'));
        await flushPromises();
        await flushPromises();

        document.getElementById('btn-toggle-edit').click();
    });

    afterEach(() => {
        jest.clearAllTimers();
        jest.useRealTimers();
    });

    it('copying a row copies uniform, notes, and activities (deep-cloned) without copying duties', () => {
        const rows = document.querySelectorAll('#prog-body tr.current-month');
        const srcRow = rows[0];
        const tgtRow = rows[1];

        srcRow.querySelector('.btn-copy-row').dispatchEvent(createDragEvent('dragstart'));
        tgtRow.dispatchEvent(createDragEvent('drop'));

        const srcData = window.ProgState.programmeData.parade_nights[0];
        const tgtData = window.ProgState.programmeData.parade_nights[1];

        expect(tgtData.date).toBe('2026-05-11');
        expect(tgtData.uniform).toBe('Greens');
        expect(tgtData.notes).toEqual(['Bring boots']);
        expect(tgtData.activities).toEqual(srcData.activities);
        expect(tgtData.duty_nco).toBe('Sgt Target');
        expect(tgtData.duty_cadet).toBe('Cdt Target');

        // Confirm deep clone
        tgtData.notes.push('Extra note');
        tgtData.activities[0].name = 'Modified';
        expect(srcData.notes).toEqual(['Bring boots']);
        expect(srcData.activities[0].name).toBe('Foot Drill');
    });

    it('swapping/moving a row swaps uniform, notes, and activities without swapping duties', () => {
        const rows = document.querySelectorAll('#prog-body tr.current-month');
        const srcRow = rows[0];
        const tgtRow = rows[1];

        srcRow.querySelector('.btn-swap-row').dispatchEvent(createDragEvent('dragstart'));
        tgtRow.dispatchEvent(createDragEvent('drop'));

        const srcData = window.ProgState.programmeData.parade_nights[0];
        const tgtData = window.ProgState.programmeData.parade_nights[1];

        expect(srcData.date).toBe('2026-05-04');
        expect(srcData.uniform).toBe('Blues');
        expect(srcData.notes).toEqual(['Parade night']);
        expect(srcData.activities[0].name).toBe('Airmanship');
        expect(srcData.duty_nco).toBe('FS Source');
        expect(srcData.duty_cadet).toBe('Cdt Source');

        expect(tgtData.date).toBe('2026-05-11');
        expect(tgtData.uniform).toBe('Greens');
        expect(tgtData.notes).toEqual(['Bring boots']);
        expect(tgtData.activities[0].name).toBe('Foot Drill');
        expect(tgtData.duty_nco).toBe('Sgt Target');
        expect(tgtData.duty_cadet).toBe('Cdt Target');
    });

    it('clearing a row clears uniform, notes, and activities without clearing duties', () => {
        const srcRow = document.querySelectorAll('#prog-body tr.current-month')[0];
        srcRow.querySelector('.btn-clear-row').click();

        const srcData = window.ProgState.programmeData.parade_nights[0];
        expect(srcData.date).toBe('2026-05-04');
        expect(srcData.uniform).toBe('');
        expect(srcData.notes).toEqual([]);
        expect(srcData.activities).toEqual([
            { classifications: ['First Class'], activity_type: '', name: '', instructor: '' },
            { classifications: ['Leading'], activity_type: '', name: '', instructor: '' }
        ]);
        expect(srcData.duty_nco).toBe('FS Source');
        expect(srcData.duty_cadet).toBe('Cdt Source');
    });

    it('keeps #btn-duty-clear clearing duty_nco and duty_cadet', () => {
        const src = fs.readFileSync(path.resolve(__dirname, '../../js/programme.js'), 'utf8');
        const dutyClearMatch = src.match(/getElementById\('btn-duty-clear'\)\.onclick\s*=\s*\(\)\s*=>\s*\{([\s\S]*?)\};/);
        expect(dutyClearMatch).not.toBeNull();
        expect(dutyClearMatch[1]).toContain("rowData.duty_nco = ''");
        expect(dutyClearMatch[1]).toContain("rowData.duty_cadet = ''");
    });

    it('renders structured date HTML rather than escaped literal tags in .date-col', () => {
        const dateCell = document.querySelector('#prog-body tr.current-month .date-col');
        expect(dateCell.querySelector('.date-day')).not.toBeNull();
        expect(dateCell.querySelector('.date-num')).not.toBeNull();
        expect(dateCell.textContent).not.toContain('<span');
    });

    it('completes dragend on .btn-copy-row and .btn-swap-row after drop without throwing and restores opacity', () => {
        const rows = document.querySelectorAll('#prog-body tr.current-month');
        const srcRow = rows[0];
        const tgtRow = rows[1];
        const copyBtn = srcRow.querySelector('.btn-copy-row');

        copyBtn.dispatchEvent(createDragEvent('dragstart'));
        expect(srcRow.style.opacity).toBe('0.4');
        tgtRow.dispatchEvent(createDragEvent('drop'));
        expect(() => copyBtn.dispatchEvent(createDragEvent('dragend'))).not.toThrow();
        expect(srcRow.style.opacity).toBe('1');

        const updatedRows = document.querySelectorAll('#prog-body tr.current-month');
        const swapBtn = updatedRows[0].querySelector('.btn-swap-row');
        swapBtn.dispatchEvent(createDragEvent('dragstart'));
        expect(updatedRows[0].style.opacity).toBe('0.4');
        updatedRows[1].dispatchEvent(createDragEvent('drop'));
        expect(() => swapBtn.dispatchEvent(createDragEvent('dragend'))).not.toThrow();
        expect(updatedRows[0].style.opacity).toBe('1');
    });

    it('clicking .btn-clear-duty clears duties only, does not open duty popover, and triggers autoSave', () => {
        const dutyPopover = document.getElementById('duty-popover');
        dutyPopover.showPopover = jest.fn();

        const srcRow = document.querySelectorAll('#prog-body tr.current-month')[0];
        const clearDutyBtn = srcRow.querySelector('.btn-clear-duty');
        expect(clearDutyBtn).not.toBeNull();

        clearDutyBtn.click();

        const srcData = window.ProgState.programmeData.parade_nights[0];
        expect(srcData.duty_nco).toBe('');
        expect(srcData.duty_cadet).toBe('');
        expect(srcData.uniform).toBe('Greens');
        expect(srcData.notes).toEqual(['Bring boots']);
        expect(srcData.activities[0].name).toBe('Foot Drill');
        expect(dutyPopover.showPopover).not.toHaveBeenCalled();

        jest.advanceTimersByTime(600);
        expect(mockApiFetch).toHaveBeenCalledWith(
            'api/programme.php?action=month',
            'POST',
            expect.objectContaining({ year: 2026, month: 5 })
        );
    });
});
