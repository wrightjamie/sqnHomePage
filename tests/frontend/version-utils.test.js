const fs = require('fs');
const path = require('path');
const {
    parseSemVer,
    compareSemVer,
    bumpSemVer,
    normalizeReleaseType,
    inferReleaseType,
    formatChangelogEntry,
    prependChangelogEntry,
    extractChangelogEntry,
    isValidVersionBump,
} = require('../../scripts/version-utils');

describe('scripts/version-utils.js', () => {
    it('parses and compares SemVer strings accurately', () => {
        expect(parseSemVer('1.2.3\n')).toEqual({ major: 1, minor: 2, patch: 3 });
        expect(parseSemVer('v1.2.3')).toBeNull();
        expect(parseSemVer('1.2')).toBeNull();
        expect(parseSemVer('1.2.3-beta')).toBeNull();

        expect(compareSemVer('1.0.0', '1.0.1')).toBe(-1);
        expect(compareSemVer('1.2.9', '1.10.0')).toBe(-1);
        expect(compareSemVer('2.0.0', '2.0.0')).toBe(0);
        expect(compareSemVer('2.0.0', '1.9.9')).toBe(1);
    });

    it('bumps fix, patch, minor, major, and explicit versions', () => {
        expect(bumpSemVer('1.0.0', 'fix')).toBe('1.0.1');
        expect(bumpSemVer('1.0.0', 'patch')).toBe('1.0.1');
        expect(bumpSemVer('1.0.9', 'minor')).toBe('1.1.0');
        expect(bumpSemVer('1.9.9', 'major')).toBe('2.0.0');
        expect(bumpSemVer('1.2.3', '1.5.0')).toBe('1.5.0');
        expect(() => bumpSemVer('1.2.3', '1.2.3')).toThrow();
    });

    it('normalizes and infers release types', () => {
        expect(normalizeReleaseType('fix')).toBe('Fix');
        expect(normalizeReleaseType('PATCH')).toBe('Fix');
        expect(normalizeReleaseType('minor')).toBe('Minor');
        expect(normalizeReleaseType('Major')).toBe('Major');
        expect(normalizeReleaseType('hotfix')).toBeNull();

        expect(inferReleaseType(null, '1.0.0')).toBe('Major');
        expect(inferReleaseType('1.2.3', '2.0.0')).toBe('Major');
        expect(inferReleaseType('1.2.3', '1.3.0')).toBe('Minor');
        expect(inferReleaseType('1.2.3', '1.2.4')).toBe('Fix');
    });

    it('formats, prepends, and extracts CHANGELOG entries', () => {
        const entry = formatChangelogEntry('1.0.1', 'fix', 'Fixed login redirect.', '2026-12-02');
        expect(entry).toBe('## [1.0.1] - 2026-12-02 (Fix)\n\nFixed login redirect.');

        const doc1 = prependChangelogEntry('', '1.0.0', 'major', 'Initial release.', '2026-12-01');
        expect(doc1).toContain('# Changelog');
        expect(doc1).toContain('## [1.0.0] - 2026-12-01 (Major)');

        const doc2 = prependChangelogEntry(doc1, '1.1.0', 'minor', 'Added feature.', '2026-12-02');
        expect(doc2.indexOf('## [1.1.0]')).toBeLessThan(doc2.indexOf('## [1.0.0]'));

        const parsed = extractChangelogEntry(doc2, '1.1.0');
        expect(parsed).toEqual({
            version: '1.1.0',
            date: '2026-12-02',
            type: 'Minor',
            narrative: 'Added feature.',
        });

        const emptyNarrative = '# Changelog\n\n## [1.0.2] - 2026-12-03 (Fix)\n\n';
        expect(extractChangelogEntry(emptyNarrative, '1.0.2')).toBeNull();
        expect(extractChangelogEntry(doc2, '9.9.9')).toBeNull();
    });

    it('validates version bumps and checks repo VERSION/package.json/CHANGELOG.md sync', () => {
        expect(isValidVersionBump(null, '1.0.0').ok).toBe(true);
        expect(isValidVersionBump('1.0.0', '1.0.0').ok).toBe(false);
        expect(isValidVersionBump('1.2.0', '1.1.9').ok).toBe(false);
        expect(isValidVersionBump('1.2.0', '1.2.1').ok).toBe(true);

        const root = path.resolve(__dirname, '../..');
        const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
        const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
        const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');

        expect(pkg.version).toBe(version);
        expect(extractChangelogEntry(changelog, version)).not.toBeNull();
    });
});
