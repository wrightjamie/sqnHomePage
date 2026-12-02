<?php
// api/version_helpers.php

/**
 * Reads and validates the application version from the root VERSION file.
 *
 * @param string|null $rootDir Optional repository root directory override.
 * @return string Valid MAJOR.MINOR.PATCH string, or 'dev' if missing/invalid.
 */
function getAppVersion(?string $rootDir = null): string {
    $dir = $rootDir ?? dirname(__DIR__);
    $versionFile = rtrim($dir, '/\\') . DIRECTORY_SEPARATOR . 'VERSION';
    if (!is_file($versionFile)) {
        return 'dev';
    }
    $content = trim((string)file_get_contents($versionFile));
    return preg_match('/^\d+\.\d+\.\d+$/', $content) === 1 ? $content : 'dev';
}
