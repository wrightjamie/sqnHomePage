<?php
// api/version_helpers.php

/**
 * Parses a strict MAJOR.MINOR.PATCH semantic version string.
 *
 * @param string $version Version string to parse.
 * @return array{major: int, minor: int, patch: int}|null Parsed components or null if invalid.
 */
function parseSemVer(string $version): ?array {
    $trimmed = trim($version);
    if (!preg_match('/^(\d+)\.(\d+)\.(\d+)$/', $trimmed, $m)) {
        return null;
    }

    return [
        'major' => (int)$m[1],
        'minor' => (int)$m[2],
        'patch' => (int)$m[3],
    ];
}

/**
 * Compares two strict SemVer strings.
 *
 * @param string $a First version string.
 * @param string $b Second version string.
 * @return int -1 if $a < $b, 0 if equal, 1 if $a > $b.
 * @throws InvalidArgumentException If either version string is invalid.
 */
function compareSemVer(string $a, string $b): int {
    $pa = parseSemVer($a);
    $pb = parseSemVer($b);
    if ($pa === null || $pb === null) {
        throw new InvalidArgumentException("Invalid SemVer string(s): '{$a}', '{$b}'");
    }

    foreach (['major', 'minor', 'patch'] as $part) {
        if ($pa[$part] !== $pb[$part]) {
            return $pa[$part] <=> $pb[$part];
        }
    }
    return 0;
}

/**
 * Computes the next SemVer string from a base version and bump target.
 *
 * @param string $version Current SemVer string.
 * @param string $part    'fix', 'patch', 'minor', 'major', or an explicit strictly greater SemVer string.
 * @return string Bumped SemVer string.
 * @throws InvalidArgumentException On invalid base version, invalid part, or non-increasing explicit version.
 */
function bumpSemVer(string $version, string $part): string {
    $parsed = parseSemVer($version);
    if ($parsed === null) {
        throw new InvalidArgumentException("Invalid current version: '{$version}'");
    }

    $target = strtolower(trim($part));
    if ($target === 'fix' || $target === 'patch') {
        return "{$parsed['major']}.{$parsed['minor']}." . ($parsed['patch'] + 1);
    }
    if ($target === 'minor') {
        return "{$parsed['major']}." . ($parsed['minor'] + 1) . ".0";
    }
    if ($target === 'major') {
        return ($parsed['major'] + 1) . ".0.0";
    }

    if (parseSemVer($part) !== null) {
        $trimmed = trim($part);
        if (compareSemVer($trimmed, $version) <= 0) {
            throw new InvalidArgumentException("Explicit version '{$trimmed}' must be greater than current '{$version}'");
        }
        return $trimmed;
    }

    throw new InvalidArgumentException("Invalid bump target '{$part}'. Use fix, minor, major, patch, or X.Y.Z.");
}

/**
 * Normalizes a release type string ('fix'/'patch', 'minor', 'major') to canonical title case.
 *
 * @param string $type Raw release type string.
 * @return string|null 'Fix', 'Minor', 'Major', or null if unrecognized.
 */
function normalizeReleaseType(string $type): ?string {
    $t = strtolower(trim($type));
    if ($t === 'fix' || $t === 'patch') {
        return 'Fix';
    }
    if ($t === 'minor') {
        return 'Minor';
    }
    if ($t === 'major') {
        return 'Major';
    }
    return null;
}

/**
 * Infers the release type ('Major', 'Minor', or 'Fix') from two SemVer strings.
 *
 * @param string|null $baseVersion Previous version, or null if initial version.
 * @param string      $newVersion  New version.
 * @return string 'Major', 'Minor', or 'Fix'.
 */
function inferReleaseType(?string $baseVersion, string $newVersion): string {
    $newParsed = parseSemVer($newVersion);
    if ($newParsed === null) {
        return 'Fix';
    }
    if ($baseVersion === null || trim($baseVersion) === '') {
        return ($newParsed['minor'] === 0 && $newParsed['patch'] === 0) ? 'Major' : 'Minor';
    }
    $baseParsed = parseSemVer($baseVersion);
    if ($baseParsed === null) {
        return 'Fix';
    }

    if ($newParsed['major'] > $baseParsed['major']) {
        return 'Major';
    }
    if ($newParsed['minor'] > $baseParsed['minor']) {
        return 'Minor';
    }
    return 'Fix';
}

/**
 * Formats a single CHANGELOG.md release entry.
 *
 * @param string      $version     SemVer string.
 * @param string      $releaseType 'Major', 'Minor', or 'Fix' (or 'patch').
 * @param string      $narrative   Human-readable summary of changes.
 * @param string|null $date        Optional ISO date (YYYY-MM-DD); defaults to today.
 * @return string Formatted markdown section.
 */
function formatChangelogEntry(string $version, string $releaseType, string $narrative, ?string $date = null): string {
    $typeLabel = normalizeReleaseType($releaseType) ?? 'Fix';
    $effectiveDate = $date ?? date('Y-m-d');
    $cleanNarrative = trim($narrative);

    return "## [{$version}] - {$effectiveDate} ({$typeLabel})\n\n{$cleanNarrative}";
}

/**
 * Prepends a new release entry to CHANGELOG.md content, preserving header text.
 *
 * @param string      $existingContent Current CHANGELOG.md contents.
 * @param string      $version         SemVer string.
 * @param string      $releaseType     'Major', 'Minor', or 'Fix'.
 * @param string      $narrative       Non-empty release narrative.
 * @param string|null $date            Optional ISO date override.
 * @return string Updated CHANGELOG.md contents.
 * @throws InvalidArgumentException If version is invalid or narrative is empty.
 */
function prependChangelogEntry(
    string $existingContent,
    string $version,
    string $releaseType,
    string $narrative,
    ?string $date = null
): string {
    $cleanVersion = trim($version);
    if (parseSemVer($cleanVersion) === null) {
        throw new InvalidArgumentException("Invalid SemVer version: '{$version}'");
    }
    if (trim($narrative) === '') {
        throw new InvalidArgumentException("Release narrative cannot be empty.");
    }

    $entry = formatChangelogEntry($cleanVersion, $releaseType, $narrative, $date);
    $normalized = str_replace(["\r\n", "\r"], "\n", $existingContent);

    if (trim($normalized) === '' || stripos($normalized, '# Changelog') === false) {
        return "# Changelog\n\nAll notable changes to this project are documented in this file.\n\n{$entry}\n";
    }

    if (preg_match('/^## \[/m', $normalized, $matches, PREG_OFFSET_CAPTURE)) {
        $pos = $matches[0][1];
        $header = rtrim(substr($normalized, 0, $pos));
        $rest = ltrim(substr($normalized, $pos));
        return "{$header}\n\n{$entry}\n\n{$rest}\n";
    }

    return rtrim($normalized) . "\n\n{$entry}\n";
}

/**
 * Extracts the release entry for a specific SemVer version from CHANGELOG.md content.
 *
 * @param string $changelogContent Raw CHANGELOG.md text.
 * @param string $version          SemVer string to locate.
 * @return array{version: string, date: string, type: string, narrative: string}|null
 */
function extractChangelogEntry(string $changelogContent, string $version): ?array {
    $cleanVersion = trim($version);
    if (parseSemVer($cleanVersion) === null) {
        return null;
    }

    $normalized = str_replace(["\r\n", "\r"], "\n", $changelogContent);
    $quotedVer = preg_quote($cleanVersion, '/');
    $pattern = '/^## \[' . $quotedVer . '\] - (\d{4}-\d{2}-\d{2}) \((Major|Minor|Fix)\)[ \t]*\n(.*?)(?=^## \[|\z)/ims';

    if (!preg_match($pattern, $normalized, $m)) {
        return null;
    }

    $narrative = trim($m[3]);
    if ($narrative === '') {
        return null;
    }

    return [
        'version' => $cleanVersion,
        'date' => $m[1],
        'type' => ucfirst(strtolower($m[2])),
        'narrative' => $narrative,
    ];
}

/**
 * Validates that a candidate version represents a valid SemVer bump over an optional base version.
 *
 * @param string|null $baseVersion Previous version (null if VERSION is being introduced for the first time).
 * @param string      $newVersion  New version to validate.
 * @return array{ok: bool, error: string|null} Validation result.
 */
function isValidVersionBump(?string $baseVersion, string $newVersion): array {
    $cleanNew = trim($newVersion);
    if (parseSemVer($cleanNew) === null) {
        return ['ok' => false, 'error' => "New version '{$cleanNew}' is not valid SemVer (expected MAJOR.MINOR.PATCH)."];
    }

    if ($baseVersion !== null && trim($baseVersion) !== '') {
        $cleanBase = trim($baseVersion);
        if (parseSemVer($cleanBase) === null) {
            return ['ok' => false, 'error' => "Base version '{$cleanBase}' is not valid SemVer."];
        }
        if (compareSemVer($cleanNew, $cleanBase) <= 0) {
            return ['ok' => false, 'error' => "Version must be bumped above {$cleanBase} (got {$cleanNew})."];
        }
    }

    return ['ok' => true, 'error' => null];
}

/**
 * Reads and validates the application version from the root VERSION file.
 *
 * @param string|null $rootDir Optional repository root directory override.
 * @return string Valid SemVer string, or 'dev' if missing/invalid.
 */
function getAppVersion(?string $rootDir = null): string {
    $dir = $rootDir ?? dirname(__DIR__);
    $versionFile = rtrim($dir, '/\\') . DIRECTORY_SEPARATOR . 'VERSION';
    if (!is_file($versionFile)) {
        return 'dev';
    }
    $content = trim((string)file_get_contents($versionFile));
    return parseSemVer($content) !== null ? $content : 'dev';
}
