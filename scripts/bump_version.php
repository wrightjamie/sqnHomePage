<?php
// scripts/bump_version.php
// CLI helper to bump VERSION, synchronize package.json, prepend CHANGELOG.md,
// and optionally commit + tag the release.

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die("CLI access only.\n");
}

require_once __DIR__ . '/../api/version_helpers.php';

$part = null;
$narrative = null;
$interactive = false;
$doCommit = false;
$doTag = false;

$args = array_slice($argv, 1);
for ($i = 0; $i < count($args); $i++) {
    $arg = $args[$i];
    if ($arg === '--interactive' || $arg === '-i') {
        $interactive = true;
    } elseif ($arg === '--commit') {
        $doCommit = true;
    } elseif ($arg === '--tag') {
        $doTag = true;
    } elseif ($arg === '-m' || $arg === '--narrative') {
        if ($i + 1 >= count($args)) {
            fwrite(STDERR, "Error: {$arg} requires a narrative string.\n");
            exit(1);
        }
        $narrative = $args[++$i];
    } elseif (strpos($arg, '--narrative=') === 0) {
        $narrative = substr($arg, strlen('--narrative='));
    } elseif ($arg === '-h' || $arg === '--help') {
        echo "Usage: php scripts/bump_version.php <fix|minor|major|X.Y.Z> -m \"Release narrative\" [--commit] [--tag]\n";
        echo "       php scripts/bump_version.php --interactive [--commit] [--tag]\n";
        exit(0);
    } elseif (strpos($arg, '-') === 0) {
        fwrite(STDERR, "Unknown option: {$arg}\n");
        exit(1);
    } elseif ($part === null) {
        $part = $arg;
    }
}

$rootDir = dirname(__DIR__);
$versionPath = $rootDir . '/VERSION';
$packagePath = $rootDir . '/package.json';
$changelogPath = $rootDir . '/CHANGELOG.md';

$currentVersion = is_file($versionPath) ? trim((string)file_get_contents($versionPath)) : '';
if (parseSemVer($currentVersion) === null) {
    fwrite(STDERR, "Error: VERSION file missing or invalid.\n");
    exit(1);
}

$isTty = function_exists('stream_isatty') ? @stream_isatty(STDIN) : true;
if ($part === null && $narrative === null && !$interactive && $isTty) {
    $interactive = true;
}

$promptStream = null;
if ($interactive) {
    $tty = @fopen('/dev/tty', 'r');
    $promptStream = $tty !== false ? $tty : STDIN;
}

if ($part === null && $interactive) {
    echo "Current version: {$currentVersion}\n";
    echo "Select update type [1=fix, 2=minor, 3=major] (default: fix): ";
    $choice = strtolower(trim((string)fgets($promptStream)));
    $map = ['' => 'fix', '1' => 'fix', '2' => 'minor', '3' => 'major'];
    $part = $map[$choice] ?? $choice;
}

if ($part === null || trim($part) === '') {
    fwrite(STDERR, "Usage: php scripts/bump_version.php <fix|minor|major|X.Y.Z> -m \"Release narrative\" [--commit] [--tag]\n");
    exit(1);
}

try {
    $nextVersion = bumpSemVer($currentVersion, $part);
} catch (InvalidArgumentException $e) {
    fwrite(STDERR, "Error: " . $e->getMessage() . "\n");
    exit(1);
}

$releaseType = normalizeReleaseType($part) ?? inferReleaseType($currentVersion, $nextVersion);

if (($narrative === null || trim($narrative) === '') && $interactive) {
    echo "Bumping {$currentVersion} -> {$nextVersion} ({$releaseType})\n";
    for ($attempt = 0; $attempt < 3; $attempt++) {
        echo "Enter release narrative (required): ";
        $input = trim((string)fgets($promptStream));
        if ($input !== '') {
            $narrative = $input;
            break;
        }
        echo "Narrative cannot be empty.\n";
    }
}

if (isset($tty) && is_resource($tty)) {
    fclose($tty);
}

if ($narrative === null || trim($narrative) === '') {
    fwrite(STDERR, "Error: A release narrative (-m \"...\") is required.\n");
    fwrite(STDERR, "Usage: php scripts/bump_version.php <fix|minor|major|X.Y.Z> -m \"Release narrative\" [--commit] [--tag]\n");
    exit(1);
}

$narrative = trim($narrative);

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

$existingChangelog = is_file($changelogPath) ? (string)file_get_contents($changelogPath) : '';
$updatedChangelog = prependChangelogEntry($existingChangelog, $nextVersion, $releaseType, $narrative);
file_put_contents($changelogPath, $updatedChangelog);

echo "Version bumped: {$currentVersion} -> {$nextVersion} ({$releaseType})\n";
echo "Updated VERSION, package.json, and CHANGELOG.md\n";

if ($doCommit) {
    $addOut = [];
    $addCode = 0;
    exec('git add VERSION package.json CHANGELOG.md 2>&1', $addOut, $addCode);
    if ($addCode !== 0) {
        fwrite(STDERR, "Git add failed: " . implode("\n", $addOut) . "\n");
        exit(1);
    }

    $firstLine = strtok($narrative, "\r\n") ?: $narrative;
    $commitMsg = "Release v{$nextVersion} ({$releaseType}): {$firstLine}";
    $commitOut = [];
    $commitCode = 0;
    exec('git commit --no-verify -m ' . escapeshellarg($commitMsg) . ' 2>&1', $commitOut, $commitCode);
    if ($commitCode !== 0) {
        fwrite(STDERR, "Git commit failed: " . implode("\n", $commitOut) . "\n");
        exit(1);
    }
    echo "Committed release: {$commitMsg}\n";
}

if ($doTag) {
    $tagName = "v{$nextVersion}";
    $tagMsg = "{$releaseType}: {$narrative}";
    $tagOut = [];
    $tagCode = 0;
    exec('git tag -a ' . escapeshellarg($tagName) . ' -m ' . escapeshellarg($tagMsg) . ' 2>&1', $tagOut, $tagCode);
    if ($tagCode !== 0) {
        fwrite(STDERR, "Git tag failed: " . implode("\n", $tagOut) . "\n");
        exit(1);
    }
    echo "Created annotated tag: {$tagName}\n";
}
