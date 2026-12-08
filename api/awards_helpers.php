<?php
// api/awards_helpers.php

/**
 * Normalizes a cadet rank token to standard RAFAC display abbreviations.
 *
 * @param string $rank Raw rank string.
 * @return string Normalized rank (e.g. 'CWO', 'FS', 'Sgt', 'Cpl', 'L/Cpl', 'Cdt').
 */
function normalizeCadetRank(string $rank): string {
    $trimmed = trim(preg_replace('/\s+/', ' ', $rank) ?? '');
    if ($trimmed === '') {
        return 'Cdt';
    }

    $map = [
        'cwo' => 'CWO',
        'fs' => 'FS',
        'fsgt' => 'FS',
        'f/sgt' => 'FS',
        'sgt' => 'Sgt',
        'cpl' => 'Cpl',
        'l/cpl' => 'L/Cpl',
        'lcpl' => 'L/Cpl',
        'cdt' => 'Cdt',
        'cadet' => 'Cdt',
    ];

    $lower = strtolower($trimmed);
    if (isset($map[$lower])) {
        return $map[$lower];
    }

    return substr($trimmed, 0, 16);
}

/**
 * Enforces `I. Surname` format on a name string so full forenames cannot be persisted.
 *
 * Accepts:
 * - Already formatted `"A. Major"` or `"J. Ball-Scroggie"`
 * - Dashy format `"Major, Alfie (Cpl)"` or `"Walton, Harvey Lander (Cdt)"`
 * - Space-separated `"Alfie Major"`
 *
 * @param string $rawName Raw name input.
 * @return string|null Formatted `I. Surname` string, or null if invalid/empty.
 */
function normalizeInitialSurname(string $rawName): ?string {
    $cleaned = trim(preg_replace('/\([^)]*\)\s*$/', '', $rawName) ?? '');
    $cleaned = trim(preg_replace('/\s+/', ' ', $cleaned) ?? '');
    if ($cleaned === '' || strlen($cleaned) > 80) {
        return null;
    }

    // Already in "I. Surname" form
    if (preg_match('/^([A-Za-z])\.\s*(.+)$/u', $cleaned, $m)) {
        $initial = strtoupper($m[1]);
        $surname = trim($m[2]);
        if ($surname === '') {
            return null;
        }
        return substr("{$initial}. {$surname}", 0, 80);
    }

    // "Surname, Forenames" format (from Dashy / VP)
    if (strpos($cleaned, ',') !== false) {
        $parts = explode(',', $cleaned, 2);
        $surname = trim($parts[0]);
        $forenames = trim($parts[1]);
        if ($surname === '' || $forenames === '') {
            return null;
        }
        $firstChar = strtoupper(substr(preg_replace('/[^A-Za-z]/', '', $forenames) ?? '', 0, 1));
        if ($firstChar === '') {
            return null;
        }
        return substr("{$firstChar}. {$surname}", 0, 80);
    }

    // "Forename Surname" format
    $tokens = preg_split('/\s+/', $cleaned) ?: [];
    if (count($tokens) >= 2) {
        $firstToken = $tokens[0];
        $surname = $tokens[count($tokens) - 1];
        $firstChar = strtoupper(substr(preg_replace('/[^A-Za-z]/', '', $firstToken) ?? '', 0, 1));
        if ($firstChar !== '' && $surname !== '') {
            return substr("{$firstChar}. {$surname}", 0, 80);
        }
    }

    return null;
}

/**
 * Subtracts whole calendar months from a reference date, clamping to the last day of the target month.
 * Avoids PHP DateTime::modify('-1 month') overflow (e.g. 2026-03-31 -> 2026-02-28).
 *
 * @param DateTimeImmutable $ref    Reference date.
 * @param int               $months Number of months to subtract (>= 0).
 * @return string ISO YYYY-MM-DD date string.
 */
function subtractCalendarMonths(DateTimeImmutable $ref, int $months): string {
    $year = (int)$ref->format('Y');
    $month = (int)$ref->format('n');
    $day = (int)$ref->format('j');

    $totalMonths = ($year * 12 + ($month - 1)) - max(0, $months);
    $targetYear = (int)floor($totalMonths / 12);
    $targetMonth = ($totalMonths % 12) + 1;
    if ($targetMonth <= 0) {
        $targetMonth += 12;
        $targetYear -= 1;
    }

    $daysInTarget = (int)(new DateTimeImmutable(sprintf('%04d-%02d-01', $targetYear, $targetMonth)))->format('t');
    $clampedDay = min($day, $daysInTarget);

    return sprintf('%04d-%02d-%02d', $targetYear, $targetMonth, $clampedDay);
}

/**
 * Resolves a timeline setting into an inclusive ISO YYYY-MM-DD cutoff date, or null for 'all'.
 *
 * @param string      $timeline      One of '1m', '3m', '6m', 'since', 'all'.
 * @param string|null $sinceDate     Explicit YYYY-MM-DD date when $timeline === 'since'.
 * @param string|null $referenceDate Optional ISO YYYY-MM-DD reference date (defaults to today).
 * @return string|null Inclusive cutoff date YYYY-MM-DD or null.
 */
function resolveAwardCutoffDate(string $timeline, ?string $sinceDate = null, ?string $referenceDate = null): ?string {
    $ref = $referenceDate !== null
        ? DateTimeImmutable::createFromFormat('!Y-m-d', $referenceDate)
        : new DateTimeImmutable('today');

    if (!$ref) {
        $ref = new DateTimeImmutable('today');
    }

    switch ($timeline) {
        case '1m':
            return subtractCalendarMonths($ref, 1);
        case '3m':
            return subtractCalendarMonths($ref, 3);
        case '6m':
            return subtractCalendarMonths($ref, 6);
        case 'since':
            if ($sinceDate !== null && preg_match('/^\d{4}-\d{2}-\d{2}$/', trim($sinceDate))) {
                $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', trim($sinceDate));
                if ($parsed && $parsed->format('Y-m-d') === trim($sinceDate)) {
                    return trim($sinceDate);
                }
            }
            return null;
        case 'all':
        default:
            return null;
    }
}

/**
 * Validates and normalizes an incoming award record, enforcing PERSEC rules.
 *
 * @param array  $row           Raw associative payload.
 * @param string $defaultSource Default source ('dashy' or 'manual').
 * @return array|null Normalized record ready for persistence, or null if invalid.
 */
function validateAwardRecord(array $row, string $defaultSource = 'dashy'): ?array {
    $rank = normalizeCadetRank((string)($row['rank'] ?? 'Cdt'));
    $rawName = (string)($row['display_name'] ?? $row['recipient'] ?? '');
    $displayName = normalizeInitialSurname($rawName);
    $category = trim((string)($row['category'] ?? ''));
    $level = trim((string)($row['level'] ?? ''));
    $awardedDate = trim((string)($row['awarded_date'] ?? ''));
    $source = in_array(($row['source'] ?? $defaultSource), ['dashy', 'manual'], true)
        ? (string)($row['source'] ?? $defaultSource)
        : $defaultSource;

    if ($displayName === null || $category === '' || $level === '') {
        return null;
    }

    if ($awardedDate === '') {
        if ($source !== 'dashy') {
            return null;
        }
    } else {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $awardedDate)) {
            return null;
        }
        $parsedDate = DateTimeImmutable::createFromFormat('!Y-m-d', $awardedDate);
        if (!$parsedDate || $parsedDate->format('Y-m-d') !== $awardedDate) {
            return null;
        }
    }

    $cadetKey = trim((string)($row['cadet_key'] ?? ''));
    if ($cadetKey === '') {
        $cadetKey = ($source === 'manual' ? 'manual_' : 'key_') . bin2hex(random_bytes(8));
    }
    // Keep cadet_key safe and bounded
    $cadetKey = substr(preg_replace('/[^a-zA-Z0-9_-]/', '', $cadetKey) ?? '', 0, 64);
    if ($cadetKey === '') {
        return null;
    }

    return [
        'cadet_key' => $cadetKey,
        'rank' => $rank,
        'display_name' => $displayName,
        'category' => substr($category, 0, 80),
        'level' => substr($level, 0, 120),
        'awarded_date' => $awardedDate,
        'source' => $source,
    ];
}

/**
 * Executes a transactional, format-aware smart sync of pre-scrubbed Dashy award records.
 *
 * Modes:
 * - 'sync_categories' (default):
 *   - 'list' format: replaces source='dashy' rows only for imported PTS categories (preserves Classifications).
 *   - 'matrix' format: removes leavers absent from roster_keys, replaces Classifications, preserves existing
 *     exact dates and co-held PTS badges, and prunes cleared/expired category rows for cadets on the roster.
 *   - 'combined' format: removes leavers absent from roster_keys and syncs union of list + matrix categories.
 * - 'replace_all_dashy': replaces all source='dashy' rows, preserving 'manual' rows.
 * - 'merge': upserts rows without deleting existing records.
 *
 * @param PDO    $pdo     Database connection.
 * @param array  $records Array of raw award rows.
 * @param string $mode    Import mode ('sync_categories', 'replace_all_dashy', 'merge').
 * @param array  $options Optional smart-sync context: 'format', 'roster_keys', 'roster_meta',
 *                        'matrix_categories', 'assume_date_for_new', 'reference_date'.
 * @return array Summary stats ['imported', 'skipped', 'deleted', 'assumed_dates', 'categories', 'last_imported_at'].
 */
function importAwardsBatch(PDO $pdo, array $records, string $mode = 'sync_categories', array $options = []): array {
    if (!in_array($mode, ['sync_categories', 'replace_all_dashy', 'merge'], true)) {
        $mode = 'sync_categories';
    }

    $rawFormat = (string)($options['format'] ?? 'list');
    $format = in_array($rawFormat, ['list', 'matrix', 'combined'], true) ? $rawFormat : 'list';
    $assumeDateForNew = !empty($options['assume_date_for_new']);
    $rawRefDate = trim((string)($options['reference_date'] ?? ''));
    $referenceDate = preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawRefDate) ? $rawRefDate : gmdate('Y-m-d');

    $rosterKeysMap = [];
    if (!empty($options['roster_keys']) && is_array($options['roster_keys'])) {
        foreach ($options['roster_keys'] as $rawKey) {
            $cleanKey = substr(preg_replace('/[^a-zA-Z0-9_-]/', '', (string)$rawKey) ?? '', 0, 64);
            if ($cleanKey !== '') {
                $rosterKeysMap[$cleanKey] = true;
            }
        }
    }

    $rosterMeta = [];
    if (!empty($options['roster_meta']) && is_array($options['roster_meta'])) {
        foreach ($options['roster_meta'] as $metaRow) {
            if (!is_array($metaRow)) continue;
            $cleanKey = substr(preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($metaRow['cadet_key'] ?? '')) ?? '', 0, 64);
            $cleanName = normalizeInitialSurname((string)($metaRow['display_name'] ?? ''));
            if ($cleanKey !== '' && $cleanName !== null) {
                $rosterKeysMap[$cleanKey] = true;
                $rosterMeta[$cleanKey] = [
                    'rank' => normalizeCadetRank((string)($metaRow['rank'] ?? 'Cdt')),
                    'display_name' => $cleanName,
                ];
            }
        }
    }

    $matrixCategories = [];
    if (!empty($options['matrix_categories']) && is_array($options['matrix_categories'])) {
        foreach ($options['matrix_categories'] as $cat) {
            $trimmedCat = substr(trim((string)$cat), 0, 80);
            if ($trimmedCat !== '') {
                $matrixCategories[$trimmedCat] = true;
            }
        }
    }
    $matrixCategoryList = array_keys($matrixCategories);
    $rosterKeys = array_keys($rosterKeysMap);

    $valid = [];
    $skipped = 0;
    $categories = [];
    $latestCadetMeta = $rosterMeta;
    $heldByCadetCategory = [];

    foreach ($records as $row) {
        if (!is_array($row)) {
            $skipped++;
            continue;
        }
        $clean = validateAwardRecord($row, 'dashy');
        if ($clean === null) {
            $skipped++;
            continue;
        }
        $clean['source'] = 'dashy';
        $dedupeKey = $clean['cadet_key'] . '|' . $clean['category'] . '|' . $clean['level'];
        if (!isset($valid[$dedupeKey]) || $clean['awarded_date'] > $valid[$dedupeKey]['awarded_date']) {
            $valid[$dedupeKey] = $clean;
        }
        $categories[$clean['category']] = true;
        $heldByCadetCategory[$clean['cadet_key'] . '|' . $clean['category']] = true;
        $latestCadetMeta[$clean['cadet_key']] = [
            'rank' => $clean['rank'],
            'display_name' => $clean['display_name'],
        ];
    }

    $categoryList = array_keys($categories);
    $importedAt = gmdate('Y-m-d\TH:i:s\Z');
    $deletedCount = 0;
    $assumedDates = 0;

    $pdo->beginTransaction();
    try {
        // Snapshot existing Dashy keys and known award dates before any deletions
        $existingKeys = [];
        $existingDates = [];
        $snapStmt = $pdo->query("SELECT cadet_key, category, level, awarded_date FROM awards WHERE source = 'dashy'");
        foreach ($snapStmt->fetchAll(PDO::FETCH_ASSOC) as $existingRow) {
            $k = $existingRow['cadet_key'] . '|' . $existingRow['category'] . '|' . $existingRow['level'];
            $existingKeys[$k] = true;
            if (!empty($existingRow['awarded_date'])) {
                $existingDates[$k] = (string)$existingRow['awarded_date'];
            }
        }

        // Preserve existing exact dates and optionally assume reference_date for brand-new undated awards
        foreach ($valid as $dedupeKey => &$rec) {
            if ($rec['awarded_date'] === '') {
                if (isset($existingDates[$dedupeKey])) {
                    $rec['awarded_date'] = $existingDates[$dedupeKey];
                } elseif (!isset($existingKeys[$dedupeKey]) && $assumeDateForNew) {
                    $rec['awarded_date'] = $referenceDate;
                    $assumedDates++;
                }
            }
        }
        unset($rec);

        if ($mode === 'replace_all_dashy') {
            $deletedCount += (int)$pdo->exec("DELETE FROM awards WHERE source = 'dashy'");
        } elseif ($mode === 'sync_categories') {
            if ($format === 'list') {
                if (count($categoryList) > 0) {
                    $placeholders = implode(',', array_fill(0, count($categoryList), '?'));
                    $delStmt = $pdo->prepare("DELETE FROM awards WHERE source = 'dashy' AND category IN ($placeholders)");
                    $delStmt->execute($categoryList);
                    $deletedCount += $delStmt->rowCount();
                }
            } elseif ($format === 'matrix') {
                if (count($rosterKeys) > 0) {
                    $rosterPlaceholders = implode(',', array_fill(0, count($rosterKeys), '?'));
                    $leaverStmt = $pdo->prepare("DELETE FROM awards WHERE source = 'dashy' AND cadet_key NOT IN ($rosterPlaceholders)");
                    $leaverStmt->execute($rosterKeys);
                    $deletedCount += $leaverStmt->rowCount();
                }
                if (isset($matrixCategories['Classifications'])) {
                    $deletedCount += (int)$pdo->exec("DELETE FROM awards WHERE source = 'dashy' AND category = 'Classifications'");
                }
                if (count($rosterKeys) > 0) {
                    $pruneStmt = $pdo->prepare("DELETE FROM awards WHERE source = 'dashy' AND cadet_key = ? AND category = ?");
                    foreach ($matrixCategoryList as $cat) {
                        if ($cat === 'Classifications') continue;
                        foreach ($rosterKeys as $cadetKey) {
                            if (!isset($heldByCadetCategory[$cadetKey . '|' . $cat])) {
                                $pruneStmt->execute([$cadetKey, $cat]);
                                $deletedCount += $pruneStmt->rowCount();
                            }
                        }
                    }
                }
            } elseif ($format === 'combined') {
                if (count($rosterKeys) > 0) {
                    $rosterPlaceholders = implode(',', array_fill(0, count($rosterKeys), '?'));
                    $leaverStmt = $pdo->prepare("DELETE FROM awards WHERE source = 'dashy' AND cadet_key NOT IN ($rosterPlaceholders)");
                    $leaverStmt->execute($rosterKeys);
                    $deletedCount += $leaverStmt->rowCount();
                }
                $unionCategories = array_values(array_unique(array_merge($categoryList, $matrixCategoryList)));
                if (count($unionCategories) > 0) {
                    $catPlaceholders = implode(',', array_fill(0, count($unionCategories), '?'));
                    $delStmt = $pdo->prepare("DELETE FROM awards WHERE source = 'dashy' AND category IN ($catPlaceholders)");
                    $delStmt->execute($unionCategories);
                    $deletedCount += $delStmt->rowCount();
                }
            }
        }

        $upsertStmt = $pdo->prepare("
            INSERT INTO awards (cadet_key, rank, display_name, category, level, awarded_date, source)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(cadet_key, category, level) DO UPDATE SET
                rank = excluded.rank,
                display_name = excluded.display_name,
                awarded_date = CASE
                    WHEN excluded.awarded_date = '' AND awards.awarded_date != '' THEN awards.awarded_date
                    ELSE excluded.awarded_date
                END,
                source = CASE WHEN awards.source = 'manual' THEN 'manual' ELSE excluded.source END
        ");

        foreach ($valid as $rec) {
            $upsertStmt->execute([
                $rec['cadet_key'],
                $rec['rank'],
                $rec['display_name'],
                $rec['category'],
                $rec['level'],
                $rec['awarded_date'],
                $rec['source'],
            ]);
        }

        // Propagate rank/name updates (e.g. promotion Cdt -> Cpl) to any preserved rows with the same cadet_key
        $updateCadetStmt = $pdo->prepare("UPDATE awards SET rank = ?, display_name = ? WHERE cadet_key = ?");
        foreach ($latestCadetMeta as $cadetKey => $meta) {
            $updateCadetStmt->execute([$meta['rank'], $meta['display_name'], $cadetKey]);
        }

        $settingsStmt = $pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES ('awards_last_imported_at', ?)");
        $settingsStmt->execute([json_encode($importedAt)]);

        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    return [
        'imported' => count($valid),
        'skipped' => $skipped,
        'deleted' => $deletedCount,
        'assumed_dates' => $assumedDates,
        'categories' => $categoryList,
        'last_imported_at' => $importedAt,
    ];
}
