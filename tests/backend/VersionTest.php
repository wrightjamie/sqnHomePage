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

    public function testBumpSemVer(): void {
        $this->assertSame('1.0.1', bumpSemVer('1.0.0', 'patch'));
        $this->assertSame('1.1.0', bumpSemVer('1.0.9', 'minor'));
        $this->assertSame('2.0.0', bumpSemVer('1.9.9', 'major'));
        $this->assertSame('1.5.0', bumpSemVer('1.2.3', '1.5.0'));

        $this->expectException(InvalidArgumentException::class);
        bumpSemVer('1.2.3', '1.2.3');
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

    public function testGetAppVersionReadsRepoVersionFile(): void {
        $version = getAppVersion(dirname(__DIR__, 2));
        $this->assertNotSame('dev', $version);
        $this->assertNotNull(parseSemVer($version));
    }
}
