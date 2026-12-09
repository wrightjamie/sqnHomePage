// js/utils/dashy-csv-parser.js
import { isHiddenAward, normalizeAwardCategoryLevel } from './awards-catalogue.js';

const MONTHS_MAP = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
};

/**
 * Pure-JS synchronous SHA-256 returning a 64-char lowercase hex digest.
 * Works reliably in plain HTTP LAN origins and JSDOM where crypto.subtle may be absent.
 *
 * @param {string} message - Input string.
 * @returns {string} 64-char lowercase hex SHA-256 digest.
 */
export function sha256Hex(message) {
    const utf8 = unescape(encodeURIComponent(String(message ?? '')));
    const bytes = new Uint8Array(utf8.length);
    for (let i = 0; i < utf8.length; i++) {
        bytes[i] = utf8.charCodeAt(i);
    }

    const K = new Uint32Array([
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ]);

    const H = new Uint32Array([
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);

    const bitLen = bytes.length * 8;
    const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLen);
    padded.set(bytes);
    padded[bytes.length] = 0x80;

    const view = new DataView(padded.buffer);
    view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    view.setUint32(paddedLen - 4, bitLen >>> 0, false);

    const W = new Uint32Array(64);
    const rotr = (n, x) => (x >>> n) | (x << (32 - n));

    for (let offset = 0; offset < paddedLen; offset += 64) {
        for (let i = 0; i < 16; i++) {
            W[i] = view.getUint32(offset + i * 4, false);
        }
        for (let i = 16; i < 64; i++) {
            const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
            const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
            W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
        }

        let [a, b, c, d, e, f, g, h] = H;
        for (let i = 0; i < 64; i++) {
            const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
            const ch = (e & f) ^ ((~e) & g);
            const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
            const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (S0 + maj) >>> 0;

            h = g;
            g = f;
            f = e;
            e = (d + temp1) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (temp1 + temp2) >>> 0;
        }

        H[0] = (H[0] + a) >>> 0;
        H[1] = (H[1] + b) >>> 0;
        H[2] = (H[2] + c) >>> 0;
        H[3] = (H[3] + d) >>> 0;
        H[4] = (H[4] + e) >>> 0;
        H[5] = (H[5] + f) >>> 0;
        H[6] = (H[6] + g) >>> 0;
        H[7] = (H[7] + h) >>> 0;
    }

    return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
}

/**
 * Parses CSV text into an array of string arrays, stripping UTF-8 BOM and handling quoted fields.
 *
 * @param {string} csvText - Raw CSV text.
 * @returns {Array<Array<string>>} Rows of parsed cells.
 */
export function parseCsvRows(csvText) {
    const text = String(csvText ?? '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                field += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(field.trim());
            field = '';
        } else if (ch === '\r') {
            if (text[i + 1] === '\n') i++;
            row.push(field.trim());
            if (row.some((c) => c !== '')) rows.push(row);
            row = [];
            field = '';
        } else if (ch === '\n') {
            row.push(field.trim());
            if (row.some((c) => c !== '')) rows.push(row);
            row = [];
            field = '';
        } else {
            field += ch;
        }
    }

    if (field.length > 0 || row.length > 0) {
        row.push(field.trim());
        if (row.some((c) => c !== '')) rows.push(row);
    }

    return rows;
}

/**
 * Converts Dashy's `"Surname, Forenames (Rank)"` or `"Forename Surname"` strictly into `I. Surname`.
 *
 * @param {string} fullName - Raw Full name field from Dashy CSV.
 * @returns {string|null} PERSEC-safe `I. Surname` string, or null if invalid.
 */
export function formatDashyName(fullName) {
    const cleaned = String(fullName ?? '')
        .replace(/\([^)]*\)\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim();

    if (!cleaned) return null;

    const alreadyMatch = cleaned.match(/^([A-Za-z])\.\s*(.+)$/);
    if (alreadyMatch) {
        return `${alreadyMatch[1].toUpperCase()}. ${alreadyMatch[2].trim()}`;
    }

    if (cleaned.includes(',')) {
        const commaIdx = cleaned.indexOf(',');
        const surname = cleaned.slice(0, commaIdx).trim();
        const forenames = cleaned.slice(commaIdx + 1).trim();
        const letterMatch = forenames.match(/[A-Za-z]/);
        if (!surname || !letterMatch) return null;
        return `${letterMatch[0].toUpperCase()}. ${surname}`;
    }

    const parts = cleaned.split(/\s+/);
    if (parts.length >= 2) {
        const letterMatch = parts[0].match(/[A-Za-z]/);
        const surname = parts[parts.length - 1];
        if (!letterMatch || !surname) return null;
        return `${letterMatch[0].toUpperCase()}. ${surname}`;
    }

    return null;
}

/**
 * Parses Dashy award date strings (`7 Feb 23`, `16 Nov 26`, `YYYY-MM-DD`, `DD/MM/YYYY`) into ISO `YYYY-MM-DD`.
 *
 * @param {string} rawDate - Raw date string.
 * @returns {string|null} ISO date string or null if unparseable.
 */
export function parseDashyDate(rawDate) {
    const s = String(rawDate ?? '').trim();
    if (!s) return null;

    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        return s;
    }

    // Dashy format: "7 Feb 23" or "16 Nov 2026"
    const dashyMatch = s.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{2}|\d{4})$/);
    if (dashyMatch) {
        const day = dashyMatch[1].padStart(2, '0');
        const mon = MONTHS_MAP[dashyMatch[2].toLowerCase()];
        if (!mon) return null;
        let year = dashyMatch[3];
        if (year.length === 2) {
            const num = parseInt(year, 10);
            year = String(num >= 70 ? 1900 + num : 2000 + num);
        }
        return `${year}-${mon}-${day}`;
    }

    // UK slash format: "07/02/2023"
    const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (slashMatch) {
        const day = slashMatch[1].padStart(2, '0');
        const mon = slashMatch[2].padStart(2, '0');
        return `${slashMatch[3]}-${mon}-${day}`;
    }

    return null;
}

const MATRIX_CATEGORY_ALIASES = {
    'classification': 'Classifications',
    'classifications': 'Classifications',
    'dofe': 'DofE',
    'radio': 'Radio',
    'cyber': 'Cyber',
    'music': 'Music',
    'aviation': 'Aviation',
    'first aid': 'First Aid',
    'leadership': 'Leadership',
    'shooting': 'Shooting',
    'space': 'Space',
    'fieldcraft': 'Fieldcraft',
    'road marching': 'Road Marching',
    'moi': 'MOI'
};

const TIER_PREFIX_RE = /^(blue|bronze|silver|gold)\b/i;
const TIER_SUFFIX_RE = /\(\s*(blue|bronze|silver|gold)\s*\)$/i;

const SPECIAL_LEVEL_PRESERVE = new Set([
    'junior leaders',
    'civilian wings',
    'pilot navigation training scheme',
    'qualified aerospace instructors course'
]);

/**
 * Normalizes a Dashy Cadet Matrix cell label into the canonical `AWARD_CATEGORIES` level name.
 *
 * @param {string} category - Canonical category name (e.g. `'First Aid'`, `'Classifications'`).
 * @param {string} rawLabel - Cell text after stripping `(Exp: ...)`.
 * @returns {string} Canonical level name.
 */
export function normalizeMatrixAwardLevel(category, rawLabel) {
    const label = String(rawLabel ?? '').replace(/\s+/g, ' ').trim();
    if (!label) return '';

    if (category === 'Classifications') {
        return label.replace(/\s+(?:Air\s+)?Cadet$/i, '').trim();
    }

    if (category === 'Radio' || category === 'Cyber' || category === 'MOI') {
        return label;
    }

    if (SPECIAL_LEVEL_PRESERVE.has(label.toLowerCase())) {
        return label;
    }

    const prefixMatch = label.match(TIER_PREFIX_RE);
    if (prefixMatch) {
        const word = prefixMatch[1].toLowerCase();
        return word.charAt(0).toUpperCase() + word.slice(1);
    }

    const suffixMatch = label.match(TIER_SUFFIX_RE);
    if (suffixMatch) {
        const word = suffixMatch[1].toLowerCase();
        return word.charAt(0).toUpperCase() + word.slice(1);
    }

    return label;
}

/**
 * Parses a single Dashy Cadet Matrix award cell (`"Blue - EFA (Exp: 16 Nov 29)"`, `"—"`, etc.).
 *
 * @param {string} rawCell - Raw CSV cell value.
 * @param {string} category - Canonical category name.
 * @param {string} [referenceDate] - ISO `YYYY-MM-DD` date used to detect expired badges.
 * @returns {{ level: string, expired: boolean } | null} Parsed level or null if empty/placeholder.
 */
export function parseMatrixCell(rawCell, category, referenceDate = new Date().toISOString().slice(0, 10)) {
    const trimmed = String(rawCell ?? '').trim();
    if (!trimmed || /^[-—–]+$/.test(trimmed) || /^(?:n\/a|none)$/i.test(trimmed)) {
        return null;
    }

    let labelPart = trimmed;
    let expired = false;
    const expMatch = trimmed.match(/\s*\(\s*Exp:\s*([^)]+)\)\s*$/i);
    if (expMatch) {
        labelPart = trimmed.slice(0, expMatch.index).trim();
        const expText = expMatch[1].trim();
        if (expText && !/^no\s+expiry$/i.test(expText)) {
            const parsedExp = parseDashyDate(expText);
            if (parsedExp && parsedExp < referenceDate) {
                expired = true;
            }
        }
    }

    const level = normalizeMatrixAwardLevel(category, labelPart);
    if (!level) return null;
    return { level, expired };
}

/**
 * Parses a Dashy CSV export in the browser, supporting both Detailed PTS Awards List CSVs and
 * Cadet Matrix CSV exports. Scrubs CIN/Computer number, Unit, and full forenames before
 * returning upload-ready PERSEC-safe award records.
 *
 * @param {string} csvText - Raw CSV file contents.
 * @param {Object} [options]
 * @param {string} [options.referenceDate] - Optional ISO YYYY-MM-DD date for expiry checks (defaults to today).
 * @returns {{ records: Array<Object>, stats: Object, errors: Array<string> }}
 */
export function parseDashyCsv(csvText, options = {}) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
        return {
            records: [],
            stats: { format: 'unknown', totalRows: 0, validCount: 0, skippedExpired: 0, skippedNonCadet: 0, skippedInvalid: 0, skippedExcluded: 0, categories: [] },
            errors: ['CSV file is empty or missing data rows.']
        };
    }

    const referenceDate = /^\d{4}-\d{2}-\d{2}$/.test(String(options.referenceDate || ''))
        ? options.referenceDate
        : new Date().toISOString().slice(0, 10);

    const headerRow = rows[0].map((h) => h.toLowerCase().trim());
    const colIdx = (aliases) => {
        for (const alias of aliases) {
            const idx = headerRow.indexOf(alias);
            if (idx !== -1) return idx;
        }
        return -1;
    };

    const idxCin = colIdx(['cin', 'computer number', 'service number']);
    const idxRank = colIdx(['rank']);
    const idxFullName = colIdx(['full name', 'name', 'cadet']);
    const idxCategory = colIdx(['award category', 'category']);
    const idxLevel = colIdx(['award level', 'level', 'award']);
    const idxPersonType = colIdx(['person type']);
    const idxDate = colIdx(['date awarded', 'awarded date', 'date']);
    const idxStatus = colIdx(['status']);

    const isListFormat = idxCategory !== -1 && idxLevel !== -1 && idxDate !== -1;

    const matrixCols = [];
    if (!isListFormat) {
        for (let c = 0; c < headerRow.length; c++) {
            const canonical = MATRIX_CATEGORY_ALIASES[headerRow[c]];
            if (canonical) {
                matrixCols.push({ index: c, category: canonical });
            }
        }
    }

    const isMatrixFormat = !isListFormat && matrixCols.length > 0;

    if (!isListFormat && !isMatrixFormat) {
        return {
            records: [],
            roster: [],
            matrixCategories: [],
            stats: { format: 'unknown', totalRows: rows.length - 1, validCount: 0, undatedCount: 0, skippedExpired: 0, skippedNonCadet: 0, skippedInvalid: 0, skippedExcluded: 0, categories: [] },
            errors: ['Unrecognized CSV columns. Expected a Dashy! Cadet Matrix export (Name + Classification/DofE/First Aid/...) or a PTS Awards List export (Award category, Award level, Date awarded).']
        };
    }

    if (idxRank === -1 || idxFullName === -1) {
        const missingCols = [];
        if (idxRank === -1) missingCols.push('Rank');
        if (idxFullName === -1) missingCols.push('Name / Full name');
        return {
            records: [],
            roster: [],
            matrixCategories: [],
            stats: { format: isMatrixFormat ? 'matrix' : 'list', totalRows: rows.length - 1, validCount: 0, undatedCount: 0, skippedExpired: 0, skippedNonCadet: 0, skippedInvalid: 0, skippedExcluded: 0, categories: [] },
            errors: [`Missing required CSV columns: ${missingCols.join(', ')}`]
        };
    }

    const dedupeMap = new Map();
    const rosterMap = new Map();
    const categoriesSet = new Set();
    let skippedExpired = 0;
    let skippedNonCadet = 0;
    let skippedInvalid = 0;
    let skippedExcluded = 0;
    const totalRows = rows.length - 1;

    for (let r = 1; r < rows.length; r++) {
        const cols = rows[r];
        const personType = idxPersonType !== -1 ? (cols[idxPersonType] || '').trim() : 'Cadet';
        if (personType && personType.toLowerCase() !== 'cadet') {
            skippedNonCadet++;
            continue;
        }

        const rawCin = idxCin !== -1 ? (cols[idxCin] || '').trim() : '';
        const rawFullName = (cols[idxFullName] || '').trim();
        const rawRank = (cols[idxRank] || '').trim() || 'Cdt';
        const displayName = formatDashyName(rawFullName);

        if (!displayName) {
            skippedInvalid++;
            continue;
        }

        const identitySeed = rawCin || rawFullName.toLowerCase();
        const cadetKey = `dashy_${sha256Hex(`sqn_awards_v1:${identitySeed}`).slice(0, 32)}`;
        const normalizedRank = rawRank.toLowerCase() === 'fsgt' ? 'FS' : rawRank;
        rosterMap.set(cadetKey, { cadet_key: cadetKey, rank: normalizedRank, display_name: displayName });

        if (isListFormat) {
            const status = idxStatus !== -1 ? (cols[idxStatus] || '').trim() : '';
            if (status && status.toLowerCase().startsWith('expired')) {
                skippedExpired++;
                continue;
            }

            const category = (cols[idxCategory] || '').trim();
            const level = (cols[idxLevel] || '').trim();
            const awardedDate = parseDashyDate(cols[idxDate] || '');

            if (!category || !level || !awardedDate) {
                skippedInvalid++;
                continue;
            }

            if (isHiddenAward(category, level)) {
                skippedExcluded++;
                continue;
            }

            const normalized = normalizeAwardCategoryLevel(category, level);
            if (isHiddenAward(normalized.category, normalized.level)) {
                skippedExcluded++;
                continue;
            }

            const dedupeKey = `${cadetKey}|${normalized.category}|${normalized.level}`;
            const existing = dedupeMap.get(dedupeKey);
            if (!existing || awardedDate > existing.awarded_date) {
                dedupeMap.set(dedupeKey, {
                    cadet_key: cadetKey,
                    rank: normalizedRank,
                    display_name: displayName,
                    category: normalized.category,
                    level: normalized.level,
                    awarded_date: awardedDate,
                    source: 'dashy'
                });
            }
            categoriesSet.add(normalized.category);
        } else {
            for (const colMeta of matrixCols) {
                const parsedCell = parseMatrixCell(cols[colMeta.index] || '', colMeta.category, referenceDate);
                if (!parsedCell) continue;
                if (parsedCell.expired) {
                    skippedExpired++;
                    continue;
                }

                if (isHiddenAward(colMeta.category, parsedCell.level)) {
                    skippedExcluded++;
                    continue;
                }

                const normalized = normalizeAwardCategoryLevel(colMeta.category, parsedCell.level);
                if (isHiddenAward(normalized.category, normalized.level)) {
                    skippedExcluded++;
                    continue;
                }

                const dedupeKey = `${cadetKey}|${normalized.category}|${normalized.level}`;
                if (!dedupeMap.has(dedupeKey)) {
                    dedupeMap.set(dedupeKey, {
                        cadet_key: cadetKey,
                        rank: normalizedRank,
                        display_name: displayName,
                        category: normalized.category,
                        level: normalized.level,
                        awarded_date: '',
                        source: 'dashy'
                    });
                }
                categoriesSet.add(normalized.category);
            }
        }
    }

    const records = Array.from(dedupeMap.values());
    const undatedCount = records.filter((rec) => !rec.awarded_date).length;
    return {
        records,
        roster: Array.from(rosterMap.values()),
        matrixCategories: isMatrixFormat ? matrixCols.map((c) => c.category) : [],
        stats: {
            format: isMatrixFormat ? 'matrix' : 'list',
            totalRows,
            validCount: records.length,
            undatedCount,
            skippedExpired,
            skippedNonCadet,
            skippedInvalid,
            skippedExcluded,
            categories: Array.from(categoriesSet)
        },
        errors: []
    };
}

/**
 * Combines multiple parsed Dashy CSV results (e.g. a PTS Awards List CSV and a Cadet Matrix CSV
 * dropped together). Exact dated records from List CSVs take precedence over undated Matrix cells
 * for any category present in the List CSV, while Classifications and roster come from Matrix.
 *
 * @param {Array<Object>} parsedResults - Array of results returned by `parseDashyCsv()`.
 * @returns {{ records: Array<Object>, roster: Array<Object>, matrixCategories: Array<string>, stats: Object, errors: Array<string> }}
 */
export function combineDashyCsvResults(parsedResults) {
    if (!Array.isArray(parsedResults) || parsedResults.length === 0) {
        return {
            records: [],
            roster: [],
            matrixCategories: [],
            stats: { format: 'unknown', totalRows: 0, validCount: 0, undatedCount: 0, skippedExpired: 0, skippedNonCadet: 0, skippedInvalid: 0, skippedExcluded: 0, categories: [] },
            errors: ['No CSV files provided.']
        };
    }

    if (parsedResults.length === 1) {
        return parsedResults[0];
    }

    const errors = parsedResults.flatMap((r) => r?.errors || []);
    if (errors.length > 0) {
        return {
            records: [],
            roster: [],
            matrixCategories: [],
            stats: { format: 'unknown', totalRows: 0, validCount: 0, undatedCount: 0, skippedExpired: 0, skippedNonCadet: 0, skippedInvalid: 0, skippedExcluded: 0, categories: [] },
            errors
        };
    }

    const hasList = parsedResults.some((r) => r.stats?.format === 'list');
    const hasMatrix = parsedResults.some((r) => r.stats?.format === 'matrix');

    const listCategories = new Set();
    for (const res of parsedResults) {
        if (res.stats?.format === 'list') {
            for (const rec of res.records || []) {
                listCategories.add(rec.category);
            }
        }
    }

    const rosterMap = new Map();
    const matrixCategoriesSet = new Set();
    const dedupeMap = new Map();
    const categoriesSet = new Set();

    let totalRows = 0;
    let skippedExpired = 0;
    let skippedNonCadet = 0;
    let skippedInvalid = 0;
    let skippedExcluded = 0;

    for (const res of parsedResults) {
        totalRows += res.stats?.totalRows || 0;
        skippedExpired += res.stats?.skippedExpired || 0;
        skippedNonCadet += res.stats?.skippedNonCadet || 0;
        skippedInvalid += res.stats?.skippedInvalid || 0;
        skippedExcluded += res.stats?.skippedExcluded || 0;

        for (const r of res.roster || []) {
            rosterMap.set(r.cadet_key, r);
        }
        for (const cat of res.matrixCategories || []) {
            matrixCategoriesSet.add(cat);
        }
    }

    // Add dated list records first, then matrix records for categories not covered by a list CSV
    const ordered = [
        ...parsedResults.filter((r) => r.stats?.format === 'list'),
        ...parsedResults.filter((r) => r.stats?.format !== 'list')
    ];

    for (const res of ordered) {
        const isMatrix = res.stats?.format === 'matrix';
        for (const rec of res.records || []) {
            if (hasList && isMatrix && listCategories.has(rec.category)) {
                continue;
            }
            const key = `${rec.cadet_key}|${rec.category}|${rec.level}`;
            const existing = dedupeMap.get(key);
            if (!existing || (!existing.awarded_date && rec.awarded_date) || (rec.awarded_date && existing.awarded_date && rec.awarded_date > existing.awarded_date)) {
                dedupeMap.set(key, rec);
            }
            categoriesSet.add(rec.category);
        }
    }

    const records = Array.from(dedupeMap.values());
    return {
        records,
        roster: Array.from(rosterMap.values()),
        matrixCategories: Array.from(matrixCategoriesSet),
        stats: {
            format: hasList && hasMatrix ? 'combined' : (hasMatrix ? 'matrix' : 'list'),
            totalRows,
            validCount: records.length,
            undatedCount: records.filter((rec) => !rec.awarded_date).length,
            skippedExpired,
            skippedNonCadet,
            skippedInvalid,
            skippedExcluded,
            categories: Array.from(categoriesSet)
        },
        errors: []
    };
}
