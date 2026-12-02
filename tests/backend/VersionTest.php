<?php
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../api/version_helpers.php';

class VersionTest extends TestCase {
    public function testParseSemVer(): void {
        $this->assertSame(['major' => 1, 'minor' => 2, 'patch' => 3], parseSemVer("1.2.3\n"));
        $this->assertNull(parseSemVer('v1.2.3'));
        $this->assertNull(parseSemVer('1.2'));
        $this->assertNull(parseSemVer('1.2.3-beta'));
    }

    public function testCompareSemVer(): void {
        $this->assertSame(-1, compareSemVer('1.0.0', '1.0.1'));
        $this->assertSame(-1, compareSemVer('1.2.9', '1.10.0'));
        $this->assertSame(0, compareSemVer('2.0.0', '2.0.0'));
        $this->assertSame(1, compareSemVer('2.0.0', '1.9.9'));
    }

    public function testBumpSemVerSupportsFixMinorMajorAndExplicit(): void {
        $this->assertSame('1.0.1', bumpSemVer('1.0.0', 'fix'));
        $this->assertSame('1.0.1', bumpSemVer('1.0.0', 'patch'));
        $this->assertSame('1.1.0', bumpSemVer('1.0.9', 'minor'));
        $this->assertSame('2.0.0', bumpSemVer('1.9.9', 'major'));
        $this->assertSame('1.5.0', bumpSemVer('1.2.3', '1.5.0'));

        $this->expectException(InvalidArgumentException::class);
        bumpSemVer('1.2.3', '1.2.3');
    }

    public function testNormalizeAndInferReleaseType(): void {
        $this->assertSame('Fix', normalizeReleaseType('fix'));
        $this->assertSame('Fix', normalizeReleaseType('PATCH'));
        $this->assertSame('Minor', normalizeReleaseType('minor'));
        $this->assertSame('Major', normalizeReleaseType('Major'));
        $this->assertNull(normalizeReleaseType('hotfix'));

        $this->assertSame('Major', inferReleaseType(null, '1.0.0'));
        $this->assertSame('Major', inferReleaseType('1.2.3', '2.0.0'));
        $this->assertSame('Minor', inferReleaseType('1.2.3', '1.3.0'));
        $this->assertSame('Fix', inferReleaseType('1.2.3', '1.2.4'));
    }

    public function testFormatAndPrependChangelogEntry(): void {
        $entry = formatChangelogEntry('1.0.1', 'fix', 'Fixed login redirect bug.', '2026-12-02');
        $this->assertSame("## [1.0.1] - 2026-12-02 (Fix)\n\nFixed login redirect bug.", $entry);

        $newDoc = prependChangelogEntry('', '1.0.0', 'major', 'Initial release.', '2026-12-01');
        $this->assertStringContainsString('# Changelog', $newDoc);
        $this->assertStringContainsString('## [1.0.0] - 2026-12-01 (Major)', $newDoc);

        $updated = prependChangelogEntry($newDoc, '1.1.0', 'minor', 'Added programme export.', '2026-12-02');
        $posNew = strpos($updated, '## [1.1.0]');
        $posOld = strpos($updated, '## [1.0.0]');
        $this->assertTrue($posNew !== false && $posOld !== false && $posNew < $posOld);
    }

    public function testExtractChangelogEntryParsesAndRejectsInvalid(): void {
        $changelog = "# Changelog\n\n## [1.1.0] - 2026-12-02 (Minor)\n\nAdded new feature.\n\n## [1.0.1] - 2026-12-01 (Fix)\n\nFixed typo.\n\n## [1.0.2] - 2026-12-03 (Fix)\n\n";

        $minor = extractChangelogEntry($changelog, '1.1.0');
        $this->assertNotNull($minor);
        $this->assertSame('Minor', $minor['type']);
        $this->assertSame('2026-12-02', $minor['date']);
        $this->assertSame('Added new feature.', $minor['narrative']);

        $fix = extractChangelogEntry($changelog, '1.0.1');
        $this->assertNotNull($fix);
        $this->assertSame('Fix', $fix['type']);
        $this->assertSame('Fixed typo.', $fix['narrative']);

        $this->assertNull(extractChangelogEntry($changelog, '1.0.2'));
        $this->assertNull(extractChangelogEntry($changelog, '9.9.9'));
    }

    public function testIsValidVersionBump(): void {
        $initial = isValidVersionBump(null, '1.0.0');
        $this->assertTrue($initial['ok']);

        $same = isValidVersionBump('1.0.0', '1.0.0');
        $this->assertFalse($same['ok']);

        $downgrade = isValidVersionBump('1.2.0', '1.1.9');
        $this->assertFalse($downgrade['ok']);

        $upgrade = isValidVersionBump('1.2.0', '1.2.1');
        $this->assertTrue($upgrade['ok']);
    }

    public function testGetAppVersionAndRepoChangelogAreInSync(): void {
        $root = dirname(__DIR__, 2);
        $version = getAppVersion($root);
        $this->assertNotSame('dev', $version);
        $this->assertNotNull(parseSemVer($version));

        $changelog = file_get_contents($root . '/CHANGELOG.md');
        $this->assertNotNull(extractChangelogEntry((string)$changelog, $version));
    }
}
