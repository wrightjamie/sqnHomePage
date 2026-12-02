<?php
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../api/version_helpers.php';

class VersionTest extends TestCase {
    public function testGetAppVersionReadsRepoVersionFile(): void {
        $root = dirname(__DIR__, 2);
        $version = getAppVersion($root);
        $this->assertNotSame('dev', $version);
        $this->assertSame(1, preg_match('/^\d+\.\d+\.\d+$/', $version));
    }

    public function testGetAppVersionFallsBackToDevWhenMissingOrInvalid(): void {
        $this->assertSame('dev', getAppVersion(__DIR__ . '/nonexistent-dir-' . uniqid()));
    }
}
