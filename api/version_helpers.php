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
 * @param string $part    'patch', 'minor', 'major', or an explicit strictly greater SemVer string.
 * @return string Bumped SemVer string.
 * @throws InvalidArgumentException On invalid base version, invalid part, or non-increasing explicit version.
 */
function bumpSemVer(string $version, string $part): string {
    $parsed = parseSemVer($version);
    if ($parsed === null) {
        throw new InvalidArgumentException("Invalid current version: '{$version}'");
    }

    $target = strtolower(trim($part));
    if ($target === 'patch') {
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

    throw new InvalidArgumentException("Invalid bump target '{$part}'. Use patch, minor, major, or X.Y.Z.");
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
