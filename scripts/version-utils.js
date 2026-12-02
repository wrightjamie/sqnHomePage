// scripts/version-utils.js
'use strict';

/**
 * Parses a strict MAJOR.MINOR.PATCH semantic version string.
 *
 * @param {string} version
 * @returns {{ major: number, minor: number, patch: number } | null}
 */
function parseSemVer(version) {
    if (typeof version !== 'string') return null;
    const trimmed = version.trim();
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(trimmed);
    if (!match) return null;

    return {
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3]),
    };
}

/**
 * Compares two strict SemVer strings.
 *
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
function compareSemVer(a, b) {
    const pa = parseSemVer(a);
    const pb = parseSemVer(b);
    if (!pa || !pb) {
        throw new Error(`Invalid SemVer string(s): '${a}', '${b}'`);
    }

    for (const part of ['major', 'minor', 'patch']) {
        if (pa[part] !== pb[part]) {
            return pa[part] < pb[part] ? -1 : 1;
        }
    }
    return 0;
}

/**
 * Computes the next SemVer string from a base version and bump target.
 *
 * @param {string} version Current SemVer string.
 * @param {string} part    'fix', 'patch', 'minor', 'major', or an explicit strictly greater X.Y.Z string.
 * @returns {string}
 */
function bumpSemVer(version, part) {
    const parsed = parseSemVer(version);
    if (!parsed) {
        throw new Error(`Invalid current version: '${version}'`);
    }

    const target = String(part || '').trim().toLowerCase();
    if (target === 'fix' || target === 'patch') {
        return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
    }
    if (target === 'minor') {
        return `${parsed.major}.${parsed.minor + 1}.0`;
    }
    if (target === 'major') {
        return `${parsed.major + 1}.0.0`;
    }

    if (parseSemVer(part)) {
        const trimmed = String(part).trim();
        if (compareSemVer(trimmed, version) <= 0) {
            throw new Error(`Explicit version '${trimmed}' must be greater than current '${version}'`);
        }
        return trimmed;
    }

    throw new Error(`Invalid bump target '${part}'. Use fix, minor, major, patch, or X.Y.Z.`);
}

/**
 * Normalizes a release type ('fix'/'patch', 'minor', 'major') to 'Fix', 'Minor', or 'Major'.
 *
 * @param {string} type
 * @returns {'Fix' | 'Minor' | 'Major' | null}
 */
function normalizeReleaseType(type) {
    if (typeof type !== 'string') return null;
    const t = type.trim().toLowerCase();
    if (t === 'fix' || t === 'patch') return 'Fix';
    if (t === 'minor') return 'Minor';
    if (t === 'major') return 'Major';
    return null;
}

/**
 * Infers the release type ('Major', 'Minor', or 'Fix') from two SemVer strings.
 *
 * @param {string | null} baseVersion
 * @param {string} newVersion
 * @returns {'Fix' | 'Minor' | 'Major'}
 */
function inferReleaseType(baseVersion, newVersion) {
    const np = parseSemVer(newVersion);
    if (!np) return 'Fix';

    if (!baseVersion || String(baseVersion).trim() === '') {
        return np.minor === 0 && np.patch === 0 ? 'Major' : 'Minor';
    }

    const bp = parseSemVer(baseVersion);
    if (!bp) return 'Fix';

    if (np.major > bp.major) return 'Major';
    if (np.minor > bp.minor) return 'Minor';
    return 'Fix';
}

/**
 * Formats a single CHANGELOG.md release entry.
 *
 * @param {string} version
 * @param {string} releaseType
 * @param {string} narrative
 * @param {string | null} [date]
 * @returns {string}
 */
function formatChangelogEntry(version, releaseType, narrative, date = null) {
    const typeLabel = normalizeReleaseType(releaseType) || 'Fix';
    const effectiveDate = date || new Date().toISOString().slice(0, 10);
    const cleanNarrative = String(narrative || '').trim();
    return `## [${version}] - ${effectiveDate} (${typeLabel})\n\n${cleanNarrative}`;
}

/**
 * Prepends a new release entry to CHANGELOG.md content.
 *
 * @param {string} existingContent
 * @param {string} version
 * @param {string} releaseType
 * @param {string} narrative
 * @param {string | null} [date]
 * @returns {string}
 */
function prependChangelogEntry(existingContent, version, releaseType, narrative, date = null) {
    const cleanVersion = String(version || '').trim();
    if (!parseSemVer(cleanVersion)) {
        throw new Error(`Invalid SemVer version: '${version}'`);
    }
    if (!narrative || String(narrative).trim() === '') {
        throw new Error('Release narrative cannot be empty.');
    }

    const entry = formatChangelogEntry(cleanVersion, releaseType, narrative, date);
    const normalized = String(existingContent || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    if (normalized.trim() === '' || !normalized.toLowerCase().includes('# changelog')) {
        return `# Changelog\n\nAll notable changes to this project are documented in this file.\n\n${entry}\n`;
    }

    const match = /^## \[/m.exec(normalized);
    if (match) {
        const header = normalized.slice(0, match.index).replace(/\s+$/, '');
        const rest = normalized.slice(match.index).replace(/^\s+/, '');
        return `${header}\n\n${entry}\n\n${rest.replace(/\s+$/, '')}\n`;
    }

    return `${normalized.replace(/\s+$/, '')}\n\n${entry}\n`;
}

/**
 * Extracts the release entry for a specific SemVer version from CHANGELOG.md content.
 *
 * @param {string} changelogContent
 * @param {string} version
 * @returns {{ version: string, date: string, type: string, narrative: string } | null}
 */
function extractChangelogEntry(changelogContent, version) {
    const cleanVersion = String(version || '').trim();
    if (!parseSemVer(cleanVersion)) return null;

    const normalized = String(changelogContent || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const escapedVersion = cleanVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(
        `^## \\[${escapedVersion}\\] - (\\d{4}-\\d{2}-\\d{2}) \\((Major|Minor|Fix)\\)[ \\t]*\\n([\\s\\S]*?)(?=^## \\[|(?![\\s\\S]))`,
        'im'
    );

    const match = regex.exec(normalized);
    if (!match) return null;

    const narrative = match[3].trim();
    if (!narrative) return null;

    const rawType = match[2].toLowerCase();
    return {
        version: cleanVersion,
        date: match[1],
        type: rawType.charAt(0).toUpperCase() + rawType.slice(1),
        narrative,
    };
}

/**
 * Validates that a candidate version represents a valid SemVer bump over an optional base version.
 *
 * @param {string | null} baseVersion
 * @param {string} newVersion
 * @returns {{ ok: boolean, error: string | null }}
 */
function isValidVersionBump(baseVersion, newVersion) {
    const cleanNew = String(newVersion || '').trim();
    if (!parseSemVer(cleanNew)) {
        return {
            ok: false,
            error: `New version '${cleanNew}' is not valid SemVer (expected MAJOR.MINOR.PATCH).`,
        };
    }

    if (baseVersion !== null && baseVersion !== undefined && String(baseVersion).trim() !== '') {
        const cleanBase = String(baseVersion).trim();
        if (!parseSemVer(cleanBase)) {
            return { ok: false, error: `Base version '${cleanBase}' is not valid SemVer.` };
        }
        if (compareSemVer(cleanNew, cleanBase) <= 0) {
            return { ok: false, error: `Version must be bumped above ${cleanBase} (got ${cleanNew}).` };
        }
    }

    return { ok: true, error: null };
}

module.exports = {
    parseSemVer,
    compareSemVer,
    bumpSemVer,
    normalizeReleaseType,
    inferReleaseType,
    formatChangelogEntry,
    prependChangelogEntry,
    extractChangelogEntry,
    isValidVersionBump,
};
