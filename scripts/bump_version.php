<?php
// scripts/bump_version.php
// CLI helper to bump VERSION and synchronize package.json.

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die("CLI access only.\n");
}

require_once __DIR__ . '/../api/version_helpers.php';

$part = $argv[1] ?? '';
if ($part === '') {
    fwrite(STDERR, "Usage: php scripts/bump_version.php <patch|minor|major|X.Y.Z>\n");
    exit(1);
}

$rootDir = dirname(__DIR__);
$versionPath = $rootDir . '/VERSION';
$packagePath = $rootDir . '/package.json';

$currentVersion = is_file($versionPath) ? trim((string)file_get_contents($versionPath)) : '';
if (parseSemVer($currentVersion) === null) {
    fwrite(STDERR, "Error: VERSION file missing or invalid.\n");
    exit(1);
}

try {
    $nextVersion = bumpSemVer($currentVersion, $part);
} catch (InvalidArgumentException $e) {
    fwrite(STDERR, "Error: " . $e->getMessage() . "\n");
    exit(1);
}

file_put_contents($versionPath, $nextVersion . "\n");

if (is_file($packagePath)) {
    $pkgRaw = (string)file_get_contents($packagePath);
    $pkg = json_decode($pkgRaw, true);
    if (!is_array($pkg)) {
        fwrite(STDERR, "Error: Failed to parse package.json.\n");
        exit(1);
    }
    $pkg['version'] = $nextVersion;
    $encoded = json_encode($pkg, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
    file_put_contents($packagePath, $encoded);
}

echo "Version bumped: {$currentVersion} -> {$nextVersion} (updated VERSION and package.json)\n";
