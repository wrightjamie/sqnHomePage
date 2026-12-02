<?php
// scripts/check_version_bump.php
// Validates that VERSION, package.json, and CHANGELOG.md are bumped and documented
// when committing, merging, or pushing to master/main, and extracts release notes for CI.

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die("CLI access only.\n");
}

require_once __DIR__ . '/../api/version_helpers.php';

$options = getopt('', ['mode:', 'base::', 'head::', 'json']);
$mode = $options['mode'] ?? 'staged';
$asJson = array_key_exists('json', $options);

/**
 * Reads a git object safely, returning null if it does not exist.
 */
function gitShowObject(string $spec): ?string {
    $cmd = 'git show ' . escapeshellarg($spec) . ' 2>&1';
    $output = [];
    $code = 0;
    exec($cmd, $output, $code);
    if ($code !== 0) {
        return null;
    }
    return implode("\n", $output);
}

/**
 * Extracts "version" from a package.json content string.
 */
function extractPackageVersion(?string $jsonContent): ?string {
    if ($jsonContent === null) {
        return null;
    }
    $decoded = json_decode($jsonContent, true);
    if (!is_array($decoded) || !isset($decoded['version'])) {
        return null;
    }
    return trim((string)$decoded['version']);
}

if ($mode === 'print-notes') {
    $head = trim((string)($options['head'] ?? 'HEAD'));
    $verRaw = gitShowObject("{$head}:VERSION");
    $chgRaw = gitShowObject("{$head}:CHANGELOG.md");

    if ($verRaw === null || $chgRaw === null) {
        fwrite(STDERR, "Missing VERSION or CHANGELOG.md at {$head}.\n");
        exit(1);
    }

    $ver = trim($verRaw);
    $entry = extractChangelogEntry($chgRaw, $ver);
    if ($entry === null) {
        fwrite(STDERR, "No CHANGELOG.md entry found for version {$ver} at {$head}.\n");
        exit(1);
    }

    if ($asJson) {
        echo json_encode($entry, JSON_UNESCAPED_SLASHES) . "\n";
    } else {
        echo $entry['narrative'] . "\n";
    }
    exit(0);
}

$baseVersion = null;
$newVersion = null;
$pkgVersion = null;
$changelogRaw = null;

if ($mode === 'staged') {
    $newRaw = gitShowObject(':VERSION');
    $pkgRaw = gitShowObject(':package.json');
    $changelogRaw = gitShowObject(':CHANGELOG.md');
    if ($newRaw === null) {
        fwrite(STDERR, "Version check failed: VERSION is missing from the staged index.\n");
        fwrite(STDERR, "Run: php scripts/bump_version.php fix -m \"Your release narrative\" && git add VERSION package.json CHANGELOG.md\n");
        exit(1);
    }
    $newVersion = trim($newRaw);
    $pkgVersion = extractPackageVersion($pkgRaw);

    $headRaw = gitShowObject('HEAD:VERSION');
    if ($headRaw !== null) {
        $baseVersion = trim($headRaw);
    }
} elseif ($mode === 'range') {
    $base = trim((string)($options['base'] ?? ''));
    $head = trim((string)($options['head'] ?? 'HEAD'));

    $isZeroBase = ($base === '' || preg_match('/^0+$/', $base) === 1);
    if (!$isZeroBase) {
        // If base and head have identical tree/commit, nothing is being pushed
        $diffCode = 0;
        $diffOut = [];
        exec('git diff --quiet ' . escapeshellarg($base) . ' ' . escapeshellarg($head), $diffOut, $diffCode);
        if ($diffCode === 0) {
            exit(0);
        }
        $baseRaw = gitShowObject("{$base}:VERSION");
        if ($baseRaw !== null) {
            $baseVersion = trim($baseRaw);
        }
    }

    $newRaw = gitShowObject("{$head}:VERSION");
    if ($newRaw === null) {
        fwrite(STDERR, "Version check failed: VERSION file is missing at {$head}.\n");
        exit(1);
    }
    $newVersion = trim($newRaw);
    $pkgVersion = extractPackageVersion(gitShowObject("{$head}:package.json"));
    $changelogRaw = gitShowObject("{$head}:CHANGELOG.md");
} else {
    fwrite(STDERR, "Unknown mode '{$mode}'. Use --mode=staged, --mode=range, or --mode=print-notes.\n");
    exit(1);
}

$check = isValidVersionBump($baseVersion, (string)$newVersion);
if (!$check['ok']) {
    fwrite(STDERR, "Version check failed: {$check['error']}\n");
    fwrite(STDERR, "When committing or pushing to master/main, bump the version and add a narrative first:\n");
    fwrite(STDERR, "  php scripts/bump_version.php fix -m \"Summary of changes\"   (or minor / major)\n");
    fwrite(STDERR, "  git add VERSION package.json CHANGELOG.md\n");
    exit(1);
}

if ($pkgVersion !== null && $pkgVersion !== $newVersion) {
    fwrite(STDERR, "Version check failed: VERSION ({$newVersion}) does not match package.json ({$pkgVersion}).\n");
    fwrite(STDERR, "Run: php scripts/bump_version.php {$newVersion} -m \"Sync package version\"\n");
    exit(1);
}

if ($changelogRaw === null || extractChangelogEntry($changelogRaw, $newVersion) === null) {
    fwrite(STDERR, "Version check failed: CHANGELOG.md is missing an entry with a narrative for v{$newVersion}.\n");
    fwrite(STDERR, "Expected heading format: ## [{$newVersion}] - YYYY-MM-DD (Fix|Minor|Major)\n");
    fwrite(STDERR, "Or run: php scripts/bump_version.php fix -m \"Summary of changes\"\n");
    exit(1);
}

echo "Version check passed: " . ($baseVersion ? "{$baseVersion} -> " : "") . "{$newVersion}\n";
exit(0);
