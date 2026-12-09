// js/utils/awards-catalogue.js

/**
 * Converts a category or badge level name to a deterministic lowercase kebab-case slug.
 *
 * @param {string} text - Raw category or level string.
 * @returns {string} Kebab-case slug.
 */
export function slugifyAwardToken(text) {
    return String(text ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

/**
 * Builds level entries with deterministic badgeUrl paths for an official RAFAC category.
 *
 * @param {string} categoryName - Canonical category title.
 * @param {Array<{label: string, shortLabel?: string, tierOrder: number, tierTheme: string}>} levels
 * @returns {Array<Object>} Enriched level metadata objects.
 */
function buildLevels(categoryName, levels) {
    const catSlug = slugifyAwardToken(categoryName);
    return levels.map((lvl) => ({
        label: lvl.label,
        shortLabel: lvl.shortLabel || lvl.label,
        tierOrder: lvl.tierOrder,
        tierTheme: lvl.tierTheme,
        badgeUrl: lvl.badgeUrl || `images/badges/${catSlug}/${slugifyAwardToken(lvl.label)}.png`
    }));
}

/**
 * Canonical RAFAC badge categories and progression levels matching Dashy CSV/HTML exports.
 */
export const AWARD_CATEGORIES = [
    {
        name: 'Classifications',
        slug: 'classifications',
        levels: buildLevels('Classifications', [
            { label: 'Junior', tierOrder: 1, tierTheme: 'classification', badgeUrl: 'images/badges/classifications/junior.svg' },
            { label: 'Second Class', tierOrder: 2, tierTheme: 'classification', badgeUrl: 'images/badges/classifications/second-class.svg' },
            { label: 'First Class', tierOrder: 3, tierTheme: 'classification', badgeUrl: 'images/badges/classifications/first-class.svg' },
            { label: 'Leading', tierOrder: 4, tierTheme: 'classification' },
            { label: 'Senior', tierOrder: 5, tierTheme: 'classification' },
            { label: 'Master', tierOrder: 6, tierTheme: 'gold' }
        ])
    },
    {
        name: 'First Aid',
        slug: 'first-aid',
        levels: buildLevels('First Aid', [
            { label: 'Blue', tierOrder: 1, tierTheme: 'blue' },
            { label: 'Bronze', tierOrder: 2, tierTheme: 'bronze' },
            { label: 'Silver', tierOrder: 3, tierTheme: 'silver' },
            { label: 'Gold', tierOrder: 4, tierTheme: 'gold' }
        ])
    },
    {
        name: 'Space',
        slug: 'space',
        levels: buildLevels('Space', [
            { label: 'Blue', tierOrder: 1, tierTheme: 'blue' },
            { label: 'Bronze', tierOrder: 2, tierTheme: 'bronze' },
            { label: 'Silver', tierOrder: 3, tierTheme: 'silver' },
            { label: 'Gold', tierOrder: 4, tierTheme: 'gold' }
        ])
    },
    {
        name: 'DofE',
        slug: 'dofe',
        levels: buildLevels('DofE', [
            { label: 'Blue', tierOrder: 1, tierTheme: 'blue' },
            { label: 'Bronze', tierOrder: 2, tierTheme: 'bronze' },
            { label: 'Silver', tierOrder: 3, tierTheme: 'silver' },
            { label: 'Gold', tierOrder: 4, tierTheme: 'gold' }
        ])
    },
    {
        name: 'Leadership',
        slug: 'leadership',
        levels: buildLevels('Leadership', [
            { label: 'Blue', tierOrder: 1, tierTheme: 'blue' },
            { label: 'Bronze', tierOrder: 2, tierTheme: 'bronze' },
            { label: 'Silver', tierOrder: 3, tierTheme: 'silver' },
            { label: 'Gold', tierOrder: 4, tierTheme: 'gold' }
        ])
    },
    {
        name: 'Road Marching',
        slug: 'road-marching',
        levels: buildLevels('Road Marching', [
            { label: 'Blue', tierOrder: 1, tierTheme: 'blue' },
            { label: 'Bronze', tierOrder: 2, tierTheme: 'bronze' },
            { label: 'Silver', tierOrder: 3, tierTheme: 'silver' },
            { label: 'Gold', tierOrder: 4, tierTheme: 'gold' }
        ])
    },
    {
        name: 'Shooting',
        slug: 'shooting',
        levels: buildLevels('Shooting', [
            { label: 'Blue', tierOrder: 1, tierTheme: 'blue' },
            { label: 'Bronze', tierOrder: 2, tierTheme: 'bronze' },
            { label: 'Silver', tierOrder: 3, tierTheme: 'silver' },
            { label: 'Gold', tierOrder: 4, tierTheme: 'gold' }
        ])
    },
    {
        name: 'Fieldcraft',
        slug: 'fieldcraft',
        levels: buildLevels('Fieldcraft', [
            { label: 'Blue', tierOrder: 1, tierTheme: 'blue' },
            { label: 'Bronze', tierOrder: 2, tierTheme: 'bronze' },
            { label: 'Silver', tierOrder: 3, tierTheme: 'silver' },
            { label: 'Gold', tierOrder: 4, tierTheme: 'gold' }
        ])
    },
    {
        name: 'MOI',
        slug: 'moi',
        levels: buildLevels('MOI', [
            { label: 'Instructor Cadet', tierOrder: 1, tierTheme: 'gold' },
            { label: 'Junior Leaders', tierOrder: 2, tierTheme: 'gold' },
            { label: 'Qualified Aerospace Instructors Course', shortLabel: 'QAIC', tierOrder: 3, tierTheme: 'gold' }
        ])
    },
    {
        name: 'Aviation',
        slug: 'aviation',
        levels: buildLevels('Aviation', [
            { label: 'Blue', tierOrder: 1, tierTheme: 'blue' },
            { label: 'Bronze', tierOrder: 2, tierTheme: 'bronze' },
            { label: 'Silver', tierOrder: 3, tierTheme: 'silver' },
            { label: 'Gold', tierOrder: 4, tierTheme: 'gold' }
        ])
    },
    {
        name: 'Radio',
        slug: 'radio',
        levels: buildLevels('Radio', [
            { label: 'Radio - Basic Operator (Blue)', shortLabel: 'Blue', tierOrder: 1, tierTheme: 'blue' },
            { label: 'Radio - Operator (Bronze)', shortLabel: 'Bronze', tierOrder: 2, tierTheme: 'bronze' },
            { label: 'Radio - Communicator (Silver)', shortLabel: 'Silver', tierOrder: 3, tierTheme: 'silver' },
            { label: 'Radio - Basic Operator (Gold)', shortLabel: 'Gold', tierOrder: 4, tierTheme: 'gold' }
        ])
    },
    {
        name: 'Cyber',
        slug: 'cyber',
        levels: buildLevels('Cyber', [
            { label: 'Cyber - Bronze Award', shortLabel: 'Bronze', tierOrder: 1, tierTheme: 'bronze' },
            { label: 'Cyber - Silver Award', shortLabel: 'Silver', tierOrder: 2, tierTheme: 'silver' },
            { label: 'Cyber - Gold Award', shortLabel: 'Gold', tierOrder: 3, tierTheme: 'gold' }
        ])
    },
    {
        name: 'Music',
        slug: 'music',
        levels: buildLevels('Music', [
            { label: 'Blue', tierOrder: 1, tierTheme: 'blue' },
            { label: 'Bronze', tierOrder: 2, tierTheme: 'bronze' },
            { label: 'Silver', tierOrder: 3, tierTheme: 'silver' },
            { label: 'Gold', tierOrder: 4, tierTheme: 'gold' }
        ])
    }
];

/**
 * Cadet ranks ordered by seniority (lowest weight = most senior).
 */
export const CADET_RANKS = [
    { rank: 'CWO', weight: 1, icon: 'images/ranks/cwo.svg' },
    { rank: 'FS', weight: 2, icon: 'images/ranks/fsgt.svg', aliases: ['FSgt'] },
    { rank: 'Sgt', weight: 3, icon: 'images/ranks/sgt.svg' },
    { rank: 'Cpl', weight: 4, icon: 'images/ranks/cpl.svg' },
    { rank: 'L/Cpl', weight: 5, icon: null, aliases: ['LCpl'] },
    { rank: 'Cdt', weight: 6, icon: 'images/ranks/cdt.svg' }
];

/**
 * Infers a PTS tier visual theme from an arbitrary award level string.
 *
 * @param {string} level - Award level name.
 * @returns {'blue'|'bronze'|'silver'|'gold'|'classification'|'special'}
 */
export function inferTierTheme(level) {
    const lower = String(level ?? '').toLowerCase();
    if (lower.includes('gold') || lower.includes('master') || lower.includes('instructor') || lower.includes('wings') || lower.includes('qaic') || lower.includes('junior leaders')) {
        return 'gold';
    }
    if (lower.includes('silver') || lower.includes('assessment')) {
        return 'silver';
    }
    if (lower.includes('bronze') || lower.includes('training') || lower.includes('amateur')) {
        return 'bronze';
    }
    if (lower.includes('blue') || lower.includes('presentation')) {
        return 'blue';
    }
    return 'special';
}

/**
 * Canonical normalized category|level pairs excluded from import and slide display.
 */
const HIDDEN_AWARD_KEYS = new Set([
    'radio|amateur radio foundation',
    'moi|presentation skills',
    'moi|methods of instruction (training)',
    'moi|methods of instruction (assessment)',
    'aviation|civilian wings',
    'aviation|pilot navigation training scheme'
]);

/**
 * Remaps legacy category/level pairs (e.g. Space QAIC or Leadership Junior Leaders)
 * to their canonical category and level.
 *
 * @param {string} category - Raw category name.
 * @param {string} level - Raw level name.
 * @returns {{category: string, level: string}} Normalized category and level.
 */
export function normalizeAwardCategoryLevel(category, level) {
    const cleanCat = String(category ?? '').trim();
    const cleanLvl = String(level ?? '').trim();
    const catNorm = cleanCat.toLowerCase();
    const lvlNorm = cleanLvl.toLowerCase();

    if (
        catNorm === 'space' &&
        (lvlNorm === 'qualified aerospace instructors course' || lvlNorm === 'qaic')
    ) {
        return { category: 'MOI', level: 'Qualified Aerospace Instructors Course' };
    }
    if (catNorm === 'leadership' && lvlNorm === 'junior leaders') {
        return { category: 'MOI', level: 'Junior Leaders' };
    }
    return { category: cleanCat, level: cleanLvl };
}

/**
 * Returns true if the given category + level pair is excluded from display and CSV import.
 *
 * @param {string} category - Award category name.
 * @param {string} level - Award level name.
 * @returns {boolean} True when the award should be hidden/excluded.
 */
export function isHiddenAward(category, level) {
    const catNorm = String(category ?? '').trim().toLowerCase();
    const lvlNorm = String(level ?? '').trim().toLowerCase();
    return HIDDEN_AWARD_KEYS.has(`${catNorm}|${lvlNorm}`);
}

/**
 * Looks up category definition by exact or case-insensitive name.
 *
 * @param {string} category - Category name.
 * @returns {Object|null} Category entry or null.
 */
export function getCategoryMeta(category) {
    const target = String(category ?? '').trim().toLowerCase();
    if (!target) return null;
    return AWARD_CATEGORIES.find((cat) => cat.name.toLowerCase() === target || cat.slug === target) || null;
}

/**
 * Looks up official badge metadata (or returns a clean fallback for custom/Special awards).
 *
 * @param {string} category - Category name.
 * @param {string} level - Level label.
 * @returns {{category: string, label: string, shortLabel: string, tierOrder: number, tierTheme: string, badgeUrl: string|null}}
 */
export function getBadgeMeta(category, level) {
    const normalized = normalizeAwardCategoryLevel(category, level);
    const catMeta = getCategoryMeta(normalized.category);
    const levelNorm = normalized.level.toLowerCase();
    if (catMeta) {
        const match = catMeta.levels.find(
            (lvl) => lvl.label.toLowerCase() === levelNorm || lvl.shortLabel.toLowerCase() === levelNorm
        );
        if (match) {
            return {
                category: catMeta.name,
                ...match
            };
        }
    }
    return {
        category: String(category ?? 'Special').trim() || 'Special',
        label: String(level ?? '').trim(),
        shortLabel: String(level ?? '').trim(),
        tierOrder: 1,
        tierTheme: inferTierTheme(level),
        badgeUrl: null
    };
}

/**
 * Resolves rank seniority weight and SVG icon path for a cadet rank.
 *
 * @param {string} rank - Cadet rank string.
 * @returns {{rank: string, weight: number, icon: string|null}}
 */
export function getRankMeta(rank) {
    const norm = String(rank ?? '').trim().toLowerCase();
    const match = CADET_RANKS.find(
        (r) => r.rank.toLowerCase() === norm || (r.aliases && r.aliases.some((a) => a.toLowerCase() === norm))
    );
    if (match) {
        return { rank: match.rank, weight: match.weight, icon: match.icon };
    }
    return { rank: String(rank ?? '').trim() || 'Cdt', weight: 99, icon: null };
}

/**
 * Extracts surname from `I. Surname` (or fallback string) for alphabetical sorting.
 *
 * @param {string} displayName - Display name string.
 * @returns {string} Surname string.
 */
function extractSortSurname(displayName) {
    const str = String(displayName ?? '').trim();
    const match = str.match(/^[A-Za-z]\.\s*(.+)$/);
    return match ? match[1].trim() : str;
}

/**
 * Comparator sorting cadets by rank seniority first (CWO -> FS -> Sgt -> Cpl -> L/Cpl -> Cdt),
 * then alphabetically by surname, then full display_name.
 *
 * @param {Object} a - First award/cadet object with `rank` and `display_name`.
 * @param {Object} b - Second award/cadet object.
 * @returns {number} Sort order.
 */
export function compareCadetSeniority(a, b) {
    const weightA = getRankMeta(a?.rank).weight;
    const weightB = getRankMeta(b?.rank).weight;
    if (weightA !== weightB) {
        return weightA - weightB;
    }
    const surnameA = extractSortSurname(a?.display_name ?? a?.recipient);
    const surnameB = extractSortSurname(b?.display_name ?? b?.recipient);
    const surnameCmp = surnameA.localeCompare(surnameB, undefined, { sensitivity: 'base' });
    if (surnameCmp !== 0) {
        return surnameCmp;
    }
    return String(a?.display_name ?? a?.recipient ?? '').localeCompare(
        String(b?.display_name ?? b?.recipient ?? ''),
        undefined,
        { sensitivity: 'base' }
    );
}
