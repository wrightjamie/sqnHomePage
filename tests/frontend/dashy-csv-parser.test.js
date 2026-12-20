import fs from 'fs';
import path from 'path';
import {
    sha256Hex,
    parseCsvRows,
    formatDashyName,
    parseDashyDate,
    parseDashyCsv,
    combineDashyCsvResults
} from '../../js/utils/dashy-csv-parser.js';

describe('Dashy CSV Parser & PERSEC Scrubber', () => {
    it('computes standard deterministic SHA-256 hex digests', () => {
        expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });

    it('formats Dashy names strictly as Initial. Surname', () => {
        expect(formatDashyName('Major, Alfie (Cpl)')).toBe('A. Major');
        expect(formatDashyName('Walton, Harvey Lander (Cdt)')).toBe('H. Walton');
        expect(formatDashyName('Ball-Scroggie, Jessie-Lou (Cdt)')).toBe('J. Ball-Scroggie');
        expect(formatDashyName('Drew, Daniel (CWO)')).toBe('D. Drew');
        expect(formatDashyName('A. Major')).toBe('A. Major');
    });

    it('parses Dashy dates across formats', () => {
        expect(parseDashyDate('7 Feb 23')).toBe('2023-02-07');
        expect(parseDashyDate('16 Nov 26')).toBe('2026-11-16');
        expect(parseDashyDate('2026-12-02')).toBe('2026-12-02');
        expect(parseDashyDate('08/03/2026')).toBe('2026-03-08');
        expect(parseDashyDate('invalid')).toBeNull();
    });

    it('parses UTF-8 BOM CSVs, scrubs CIN/forenames, filters Expired & non-Cadet rows, and deduplicates', () => {
        const csv = '\uFEFFCIN,Rank,Full name,Unit,Award category,Award level,Person type,Date awarded,Date expires,Status,Days to expiry\r\n'
            + '3002060024004,Cpl,"Major, Alfie (Cpl)",2459 (Poulton Le Fylde),First Aid,Bronze,Cadet,28 Aug 25,28 Aug 28,Current,\r\n'
            + '3024590026011,Cdt,"Ball-Scroggie, Jessie-Lou (Cdt)",2459 (Poulton Le Fylde),First Aid,Blue,Cadet,16 Nov 26,16 Nov 29,Current,\r\n'
            + '3024590022025,Cdt,"Hyde, Samuel (Cdt)",2459 (Poulton Le Fylde),First Aid,Blue,Cadet,23 Mar 23,23 Mar 26,Expired,\r\n'
            + '30390952,WO,"Wright, Jamie (WO)",2459 (Poulton Le Fylde),First Aid,Gold,Staff,10 Jan 25,No expiry,Current,\r\n'
            + '3024590026019,Cdt,"Walton, Harvey Lander (Cdt)",2459 (Poulton Le Fylde),First Aid,Blue,Cadet,5 Nov 26,5 Nov 29,Current,\r\n';

        const result = parseDashyCsv(csv);
        expect(result.errors).toEqual([]);
        expect(result.stats.totalRows).toBe(5);
        expect(result.stats.validCount).toBe(3);
        expect(result.stats.skippedExpired).toBe(1);
        expect(result.stats.skippedNonCadet).toBe(1);
        expect(result.stats.categories).toEqual(['First Aid']);

        const major = result.records.find((r) => r.display_name === 'A. Major');
        expect(major).toBeDefined();
        expect(major.rank).toBe('Cpl');
        expect(major.awarded_date).toBe('2025-08-28');
        expect(major.cadet_key).toMatch(/^dashy_[0-9a-f]{32}$/);

        // Ensure zero CIN, Unit, or full forenames leak into records
        const serialized = JSON.stringify(result.records);
        expect(serialized).not.toContain('3002060024004');
        expect(serialized).not.toContain('Alfie');
        expect(serialized).not.toContain('Jessie-Lou');
        expect(serialized).not.toContain('Harvey');
        expect(serialized).not.toContain('Poulton Le Fylde');
    });

    it('handles parseCsvRows with escaped quotes inside quoted values', () => {
        const rows = parseCsvRows('A,B\n"One, ""Two""",Three');
        expect(rows).toEqual([['A', 'B'], ['One, "Two"', 'Three']]);
    });

    it('exports initAwardsAdmin and loadAdminAwards in js/admin/awards-admin.js and wires them in admin.js', () => {
        const adminJs = fs.readFileSync(path.resolve(__dirname, '../../js/admin.js'), 'utf8');
        const awardsAdminJs = fs.readFileSync(path.resolve(__dirname, '../../js/admin/awards-admin.js'), 'utf8');

        expect(awardsAdminJs).toContain('export function createAwardsAdmin()');
        expect(awardsAdminJs).toContain('function initAwardsAdmin()');
        expect(awardsAdminJs).toContain('async function loadAdminAwards()');
        expect(awardsAdminJs.match(/function initAwardsAdmin\(\)/g)).toHaveLength(1);
        expect(adminJs).toContain('createAwardsAdmin');
        expect(adminJs).toContain('awardsAdmin.initAwardsAdmin()');
        expect(adminJs).toContain('awardsAdmin.loadAdminAwards()');
    });

    it('parses Dashy Cadet Matrix CSV exports across all 13 categories, strips PII, and filters expired badges', () => {
        const matrixCsv = '\uFEFFComputer number,Rank,Name,Age,Service age,Unit,Classification,DofE,Radio,Cyber,Music,Aviation,First Aid,Leadership,Shooting,Space,Fieldcraft,Road Marching,MOI\r\n'
            + '3000000000001,Cpl,"Alpha, Alice (Cpl)",16y 00m 00d,3y 0m 0d,9999 (Test Sqn),Senior Cadet,Bronze DofE (Exp: No expiry),Radio - Communicator (Silver) (Exp: No expiry),Cyber - Silver Award (Exp: No expiry),Wing Musician (Bronze) (Exp: No expiry),Blue (Exp: No expiry),Blue - EFA (Exp: 23 Mar 26),Silver Air Cadet Foundation Leadership (Exp: No expiry),Bronze (Exp: No expiry),Silver Space (Exp: No expiry),Silver Fieldcraft (Exp: No expiry),Blue Road Marching (Exp: No expiry),Instructor Cadet (Exp: No expiry)\r\n'
            + '3000000000002,Cdt,"Bravo, Ben (Cdt)",13y 00m 00d,0y 6m 0d,9999 (Test Sqn),Second Class Cadet,—,—,—,Musician (Blue) (Exp: No expiry),—,Blue - EFA (Exp: 16 Nov 29),—,—,—,—,—,—\r\n';

        const result = parseDashyCsv(matrixCsv, { referenceDate: '2026-12-08' });
        expect(result.errors).toEqual([]);
        expect(result.stats.format).toBe('matrix');
        expect(result.stats.totalRows).toBe(2);
        expect(result.stats.skippedExpired).toBe(1);
        expect(result.stats.categories).toHaveLength(13);

        const aliceRecords = result.records.filter((r) => r.display_name === 'A. Alpha');
        expect(aliceRecords.find((r) => r.category === 'Classifications')?.level).toBe('Senior');
        expect(aliceRecords.find((r) => r.category === 'DofE')?.level).toBe('Bronze');
        expect(aliceRecords.find((r) => r.category === 'Radio')?.level).toBe('Radio - Communicator (Silver)');
        expect(aliceRecords.find((r) => r.category === 'Cyber')?.level).toBe('Cyber - Silver Award');
        expect(aliceRecords.find((r) => r.category === 'Music')?.level).toBe('Bronze');
        expect(aliceRecords.find((r) => r.category === 'Leadership')?.level).toBe('Silver');
        expect(aliceRecords.find((r) => r.category === 'MOI')?.level).toBe('Instructor Cadet');
        expect(aliceRecords.find((r) => r.category === 'First Aid')).toBeUndefined(); // Expired 23 Mar 26

        const benFirstAid = result.records.find((r) => r.display_name === 'B. Bravo' && r.category === 'First Aid');
        expect(benFirstAid?.level).toBe('Blue');
        expect(benFirstAid?.awarded_date).toBe('');

        // Computer number hashes identically to CIN
        expect(aliceRecords[0].cadet_key).toBe(`dashy_${sha256Hex('sqn_awards_v1:3000000000001').slice(0, 32)}`);

        const serialized = JSON.stringify(result.records);
        expect(serialized).not.toContain('3000000000001');
        expect(serialized).not.toContain('Alice');
        expect(serialized).not.toContain('Ben');
        expect(serialized).not.toContain('9999');
        expect(result.roster).toHaveLength(2);
        expect(result.matrixCategories).toHaveLength(13);
        expect(result.stats.undatedCount).toBe(result.records.length);
    });

    it('combines PTS List CSV and Cadet Matrix CSV keeping exact dates, co-held badges, and Classifications', () => {
        const listCsv = 'CIN,Rank,Full name,Unit,Award category,Award level,Person type,Date awarded,Date expires,Status,Days to expiry\n'
            + '3000000000001,Cpl,"Alpha, Alice (Cpl)",9999,Radio,Radio - Operator (Bronze),Cadet,8 Mar 26,No expiry,Current,\n'
            + '3000000000001,Cpl,"Alpha, Alice (Cpl)",9999,Radio,Radio - Communicator (Silver),Cadet,27 Sep 26,No expiry,Current,\n';

        const matrixCsv = 'Computer number,Rank,Name,Unit,Classification,Radio\n'
            + '3000000000001,Cpl,"Alpha, Alice (Cpl)",9999,Senior Cadet,Radio - Communicator (Silver) (Exp: No expiry)\n'
            + '3000000000002,Cdt,"Bravo, Ben (Cdt)",9999,Second Class Cadet,—\n';

        const listRes = parseDashyCsv(listCsv);
        const matrixRes = parseDashyCsv(matrixCsv, { referenceDate: '2026-12-08' });
        const combined = combineDashyCsvResults([matrixRes, listRes]);

        expect(combined.errors).toEqual([]);
        expect(combined.stats.format).toBe('combined');
        expect(combined.roster).toHaveLength(2);
        expect(combined.matrixCategories).toEqual(['Classifications', 'Radio']);

        // Both co-held Radio badges from List CSV kept with exact dates; Classifications pulled from Matrix
        expect(combined.records.find((r) => r.level === 'Radio - Operator (Bronze)')?.awarded_date).toBe('2026-03-08');
        expect(combined.records.find((r) => r.level === 'Radio - Communicator (Silver)')?.awarded_date).toBe('2026-09-27');
        expect(combined.records.find((r) => r.display_name === 'A. Alpha' && r.category === 'Classifications')?.level).toBe('Senior');
        expect(combined.records.find((r) => r.display_name === 'B. Bravo' && r.category === 'Classifications')?.level).toBe('Second Class');
    });

    it('excludes Amateur Radio Foundation and non-Instructor MOI levels in both List and Matrix CSVs', () => {
        const listCsv = 'CIN,Rank,Full name,Unit,Award category,Award level,Person type,Date awarded,Date expires,Status,Days to expiry\n'
            + '3000000000001,Cpl,"Alpha, Alice (Cpl)",9999,Radio,Amateur Radio Foundation,Cadet,8 Mar 26,No expiry,Current,\n'
            + '3000000000001,Cpl,"Alpha, Alice (Cpl)",9999,Radio,Radio - Operator (Bronze),Cadet,18 Jan 26,No expiry,Current,\n'
            + '3000000000001,Cpl,"Alpha, Alice (Cpl)",9999,MOI,Presentation Skills,Cadet,26 Mar 26,No expiry,Current,\n'
            + '3000000000001,Cpl,"Alpha, Alice (Cpl)",9999,MOI,Methods of Instruction (Training),Cadet,14 Jun 26,No expiry,Current,\n'
            + '3000000000001,Cpl,"Alpha, Alice (Cpl)",9999,MOI,Methods of Instruction (Assessment),Cadet,26 Jun 26,No expiry,Current,\n'
            + '3000000000001,Cpl,"Alpha, Alice (Cpl)",9999,MOI,Instructor Cadet,Cadet,29 Jun 26,No expiry,Current,\n';

        const listRes = parseDashyCsv(listCsv);
        expect(listRes.errors).toEqual([]);
        expect(listRes.stats.skippedExcluded).toBe(4);
        expect(listRes.records.map((r) => `${r.category}|${r.level}`)).toEqual([
            'Radio|Radio - Operator (Bronze)',
            'MOI|Instructor Cadet'
        ]);

        const matrixCsv = 'Computer number,Rank,Name,Unit,Radio,MOI\n'
            + '3000000000002,Cdt,"Bravo, Ben (Cdt)",9999,Amateur Radio Foundation (Exp: No expiry),Methods of Instruction (Training) (Exp: No expiry)\n'
            + '3000000000003,Cpl,"Charlie, Cara (Cpl)",9999,Radio - Operator (Bronze) (Exp: No expiry),Instructor Cadet (Exp: No expiry)\n';

        const matrixRes = parseDashyCsv(matrixCsv, { referenceDate: '2026-12-08' });
        expect(matrixRes.errors).toEqual([]);
        expect(matrixRes.stats.skippedExcluded).toBe(2);
        expect(matrixRes.records.map((r) => `${r.category}|${r.level}`)).toEqual([
            'Radio|Radio - Operator (Bronze)',
            'MOI|Instructor Cadet'
        ]);
    });

    it('remaps Space QAIC and Leadership Junior Leaders to MOI and excludes Aviation Civilian/PNTS', () => {
        const listCsv = 'CIN,Rank,Full name,Unit,Award category,Award level,Person type,Date awarded,Date expires,Status,Days to expiry\n'
            + '3000000000001,Sgt,"Alpha, Alice (Sgt)",9999,Space,Qualified Aerospace Instructors Course,Cadet,8 Mar 26,No expiry,Current,\n'
            + '3000000000002,Cpl,"Bravo, Ben (Cpl)",9999,Leadership,Junior Leaders,Cadet,18 Jan 26,No expiry,Current,\n'
            + '3000000000003,Cdt,"Charlie, Cara (Cdt)",9999,Aviation,Civilian Wings,Cadet,26 Mar 26,No expiry,Current,\n'
            + '3000000000003,Cdt,"Charlie, Cara (Cdt)",9999,Aviation,Pilot Navigation Training Scheme,Cadet,26 Mar 26,No expiry,Current,\n';

        const res = parseDashyCsv(listCsv);
        expect(res.errors).toEqual([]);
        expect(res.stats.skippedExcluded).toBe(2);
        expect(res.records.map((r) => `${r.category}|${r.level}`)).toEqual([
            'MOI|Qualified Aerospace Instructors Course',
            'MOI|Junior Leaders'
        ]);
    });
});
