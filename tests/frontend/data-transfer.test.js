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

    it('includes bundled image counts in map_locations and org_charts summaries', () => {
        const mapSummary = validateAndSummarizeImport({
            type: 'map_locations',
            schema_version: 1,
            data: {
                locations: [{ name: 'RAF Woodvale', category: 'RAF Station' }]
            }
        }, 'map_locations', { bundledImages: 3 });
        expect(mapSummary.ok).toBe(true);
        expect(mapSummary.summaryLines.some((l) => l.includes('Bundled images: 3'))).toBe(true);

        const orgSummary = validateAndSummarizeImport({
            type: 'org_charts',
            schema_version: 1,
            data: {
                charts: [{ name: 'Wing Staff', tiers: [{ title: 'HQ', members: [{ rank: 'Wg Cdr', name: 'A. One' }] }] }]
            }
        }, 'org_charts', { bundledImages: 2 });
        expect(orgSummary.ok).toBe(true);
        expect(orgSummary.summaryLines.some((l) => l.includes('Bundled images: 2'))).toBe(true);
    });

    it('previews and uploads a .zip bundle via FormData when acceptBundles is enabled', async () => {
        const { openDataImportDialog } = await import('../../js/utils/data-transfer.js');

        document.body.innerHTML = `
            <dialog id="data-import-dialog">
                <h2 id="data-import-dialog-title"></h2>
                <p id="data-import-dialog-desc"></p>
                <input type="file" id="data-import-file" />
                <div id="data-import-preview" class="hidden"></div>
                <div id="data-import-error" class="hidden"></div>
                <div id="data-import-programme-sections" class="hidden"></div>
                <select id="data-import-mode"></select>
                <div id="data-import-replace-warning" class="hidden"></div>
                <button id="btn-confirm-data-import" disabled></button>
                <button id="btn-cancel-data-import"></button>
            </dialog>
        `;
        const dialog = document.getElementById('data-import-dialog');
        dialog.showModal = jest.fn(() => { dialog.open = true; });
        dialog.close = jest.fn(() => { dialog.open = false; });

        const previewPayload = {
            type: 'map_locations',
            schema_version: 1,
            data: { locations: [{ name: 'RAF Cosford', category: 'RAF Station' }] }
        };

        const mockFetch = jest.fn()
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    success: true,
                    data: { payload: previewPayload, bundled_images: 1 }
                })
            })
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    success: true,
                    data: { created: 1, updated: 0, skipped: 0, images_imported: 1, images_reused: 0, images_skipped: 0 }
                })
            });
        global.fetch = mockFetch;

        const onImported = jest.fn();
        openDataImportDialog({
            type: 'map_locations',
            title: 'Import Map Locations',
            endpoint: 'api/map_locations.php?action=import',
            acceptBundles: true,
            onImported
        });

        const fileInput = document.getElementById('data-import-file');
        expect(fileInput.accept).toContain('.zip');

        const zipFile = new File(['PK-dummy'], 'stations.zip', { type: 'application/zip' });
        Object.defineProperty(fileInput, 'files', { value: [zipFile], configurable: true });
        fileInput.dispatchEvent(new Event('change'));
        await new Promise((r) => setTimeout(r, 20));

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const [previewUrl, previewOpts] = mockFetch.mock.calls[0];
        expect(previewUrl).toBe('api/map_locations.php?action=import');
        expect(previewOpts.body).toBeInstanceOf(FormData);
        expect(previewOpts.body.get('preview')).toBe('1');
        expect(document.getElementById('data-import-preview').innerHTML).toContain('Bundled images: 1');

        const confirmBtn = document.getElementById('btn-confirm-data-import');
        expect(confirmBtn.disabled).toBe(false);
        confirmBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        expect(mockFetch).toHaveBeenCalledTimes(2);
        const [, uploadOpts] = mockFetch.mock.calls[1];
        expect(uploadOpts.body).toBeInstanceOf(FormData);
        expect(uploadOpts.body.get('mode')).toBe('merge');
        expect(uploadOpts.body.get('preview')).toBeNull();
        expect(onImported).toHaveBeenCalledTimes(1);
    });

    it('lists suitable example_data files and loads one into preview when clicked', async () => {
        const { openDataImportDialog } = await import('../../js/utils/data-transfer.js');

        document.body.innerHTML = `
            <dialog id="data-import-dialog">
                <h2 id="data-import-dialog-title"></h2>
                <p id="data-import-dialog-desc"></p>
                <input type="file" id="data-import-file" />
                <div id="data-import-examples" class="hidden">
                    <div id="data-import-examples-list"></div>
                </div>
                <div id="data-import-preview" class="hidden"></div>
                <div id="data-import-error" class="hidden"></div>
                <div id="data-import-programme-sections" class="hidden"></div>
                <select id="data-import-mode"></select>
                <div id="data-import-replace-warning" class="hidden"></div>
                <button id="btn-confirm-data-import" disabled></button>
                <button id="btn-cancel-data-import"></button>
            </dialog>
        `;
        const dialog = document.getElementById('data-import-dialog');
        dialog.showModal = jest.fn(() => { dialog.open = true; });
        dialog.close = jest.fn(() => { dialog.open = false; });

        const exampleEnvelope = {
            type: 'org_charts',
            schema_version: 1,
            data: {
                charts: [{ name: 'Wing Staff', tiers: [{ title: 'HQ', members: [{ rank: 'Wg Cdr', name: 'A. One' }] }] }]
            }
        };

        const mockFetch = jest.fn()
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    success: true,
                    data: {
                        files: [
                            {
                                filename: 'cumbria-lancashire-wing-staff-org-chart.json',
                                label: 'Cumbria Lancashire Wing Staff Org Chart',
                                format: 'json',
                                summary: '1 chart · 1 person'
                            }
                        ]
                    }
                })
            })
            .mockResolvedValueOnce({
                ok: true,
                headers: { get: () => '' },
                blob: async () => new Blob([JSON.stringify(exampleEnvelope)], { type: 'application/json' })
            });
        global.fetch = mockFetch;

        openDataImportDialog({
            type: 'org_charts',
            title: 'Import Org Charts',
            endpoint: 'api/org_charts.php?action=import'
        });
        await new Promise((r) => setTimeout(r, 20));

        expect(mockFetch).toHaveBeenCalledWith('api/example_data.php?action=list&type=org_charts', expect.any(Object));
        const examplesWrap = document.getElementById('data-import-examples');
        expect(examplesWrap.classList.contains('hidden')).toBe(false);

        const itemBtn = document.querySelector('.data-import-example-item');
        expect(itemBtn).not.toBeNull();
        expect(itemBtn.textContent).toContain('Cumbria Lancashire Wing Staff Org Chart');

        itemBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        expect(mockFetch).toHaveBeenCalledWith(
            'api/example_data.php?action=fetch&type=org_charts&file=cumbria-lancashire-wing-staff-org-chart.json',
            expect.any(Object)
        );
        expect(itemBtn.classList.contains('active')).toBe(true);
        expect(document.getElementById('data-import-preview').innerHTML).toContain('1 org chart');
        expect(document.getElementById('btn-confirm-data-import').disabled).toBe(false);
    });
});
