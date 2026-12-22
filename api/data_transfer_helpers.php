<?php
// api/data_transfer_helpers.php

const DATA_TRANSFER_APP = 'aircadet-displayboard';
const DATA_TRANSFER_SCHEMA_VERSION = 1;
const DATA_TRANSFER_WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * Wraps an exportable element payload in the standard displayboard transfer envelope.
 *
 * @param string $type Element identifier ('org_charts', 'flights', 'map_locations', or 'programme').
 * @param array  $data Element-specific portable payload.
 * @return array Envelope ready for JSON encoding.
 */
function buildExportEnvelope(string $type, array $data): array {
    return [
        'app' => DATA_TRANSFER_APP,
        'schema_version' => DATA_TRANSFER_SCHEMA_VERSION,
        'type' => $type,
        'exported_at' => gmdate('Y-m-d\TH:i:s\Z'),
        'data' => $data,
    ];
}

/**
 * Validates a decoded import payload envelope and returns the inner `data` array.
 *
 * @param array  $rawPayload   Decoded JSON payload from an uploaded export file.
 * @param string $expectedType Expected element type.
 * @return array{ok: bool, data?: array, error?: string}
 */
function extractImportData(array $rawPayload, string $expectedType): array {
    if (array_key_exists('type', $rawPayload)) {
        $actualType = trim((string)$rawPayload['type']);
        if ($actualType !== $expectedType) {
            return [
                'ok' => false,
                'error' => "This file is a '{$actualType}' export, not '{$expectedType}'.",
            ];
        }
    } else {
        return [
            'ok' => false,
            'error' => 'Invalid export file: missing element type.',
        ];
    }

    if (array_key_exists('schema_version', $rawPayload)) {
        $version = $rawPayload['schema_version'];
        if (!is_numeric($version) || (int)$version < 1 || (int)$version > DATA_TRANSFER_SCHEMA_VERSION) {
            return [
                'ok' => false,
                'error' => 'Unsupported export schema version.',
            ];
        }
    }

    if (!isset($rawPayload['data']) || !is_array($rawPayload['data'])) {
        return [
            'ok' => false,
            'error' => 'Invalid export file: missing data payload.',
        ];
    }

    return [
        'ok' => true,
        'data' => $rawPayload['data'],
    ];
}

/**
 * Sanitizes an image URL for portable JSON import/export.
 * Allows empty strings, local relative paths under uploads/, images/, or assets/ (without traversal),
 * and valid http/https URLs. Rejects unsafe schemes such as javascript: or data:.
 *
 * @param string $url Raw image URL or relative path.
 * @return string Sanitized URL or empty string if rejected.
 */
function sanitizePortableImageUrl(string $url): string {
    $trimmed = mb_substr(trim($url), 0, 300);
    if ($trimmed === '') {
        return '';
    }

    // Disallow control characters, backslashes, or parent-directory traversal
    if (preg_match('/[\x00-\x1F\x7F\\\\]/', $trimmed) || strpos($trimmed, '..') !== false) {
        return '';
    }

    if (preg_match('#^(uploads|images|assets)/#i', $trimmed)) {
        return $trimmed;
    }

    if (preg_match('#^https?://#i', $trimmed) && filter_var($trimmed, FILTER_VALIDATE_URL) !== false) {
        return $trimmed;
    }

    return '';
}

/**
 * Exports all org charts or a single org chart by ID in the portable transfer envelope.
 *
 * @param PDO      $pdo     Database connection.
 * @param int|null $chartId Optional single org chart ID.
 * @return array{ok: bool, envelope?: array, chart_name?: string|null, error?: string}
 */
function exportOrgChartsData(PDO $pdo, ?int $chartId = null): array {
    if ($chartId !== null && $chartId > 0) {
        $stmt = $pdo->prepare("SELECT name, subtitle, tiers_json FROM org_charts WHERE id = ?");
        $stmt->execute([$chartId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        if (empty($rows)) {
            return ['ok' => false, 'error' => 'Org chart not found'];
        }
        $singleName = (string)$rows[0]['name'];
    } else {
        $stmt = $pdo->query("SELECT name, subtitle, tiers_json FROM org_charts ORDER BY name ASC, id ASC");
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $singleName = null;
    }

    $charts = [];
    foreach ($rows as $row) {
        $decoded = json_decode((string)$row['tiers_json'], true);
        $tiers = sanitizeOrgChartTiers(is_array($decoded) ? $decoded : []);
        $charts[] = [
            'name' => (string)$row['name'],
            'subtitle' => (string)($row['subtitle'] ?? ''),
            'tiers' => $tiers,
        ];
    }

    return [
        'ok' => true,
        'envelope' => buildExportEnvelope('org_charts', ['charts' => $charts]),
        'chart_name' => $singleName,
    ];
}

/**
 * Imports org charts from a transfer envelope.
 *
 * Modes:
 * - 'merge': updates existing charts matching by case-insensitive name, inserts new ones.
 * - 'append': always inserts imported charts as new entries.
 * - 'replace': deletes all existing charts before inserting imported charts.
 *
 * @param PDO    $pdo        Database connection.
 * @param array  $rawPayload Decoded JSON envelope.
 * @param string $mode       Import mode ('merge', 'append', or 'replace').
 * @return array{ok: bool, stats?: array, error?: string}
 */
function importOrgChartsData(PDO $pdo, array $rawPayload, string $mode = 'merge'): array {
    $validModes = ['merge', 'append', 'replace'];
    $mode = in_array($mode, $validModes, true) ? $mode : 'merge';

    $extracted = extractImportData($rawPayload, 'org_charts');
    if (!$extracted['ok']) {
        return $extracted;
    }

    $rawCharts = $extracted['data']['charts'] ?? null;
    if (!is_array($rawCharts) || empty($rawCharts)) {
        return ['ok' => false, 'error' => 'No valid org charts found in file'];
    }

    $validCharts = [];
    $skipped = 0;
    foreach ($rawCharts as $chart) {
        if (!is_array($chart)) {
            $skipped++;
            continue;
        }
        $name = mb_substr(trim((string)($chart['name'] ?? '')), 0, 120);
        if ($name === '') {
            $skipped++;
            continue;
        }
        $subtitle = mb_substr(trim((string)($chart['subtitle'] ?? '')), 0, 160);
        $rawTiers = is_array($chart['tiers'] ?? null) ? $chart['tiers'] : [];
        $tiers = sanitizeOrgChartTiers($rawTiers);
        foreach ($tiers as &$tier) {
            if (!empty($tier['members']) && is_array($tier['members'])) {
                foreach ($tier['members'] as &$member) {
                    $member['photoUrl'] = sanitizePortableImageUrl((string)($member['photoUrl'] ?? ''));
                }
                unset($member);
            }
        }
        unset($tier);

        $validCharts[] = [
            'name' => $name,
            'subtitle' => $subtitle,
            'tiers_json' => (string)json_encode($tiers),
        ];
    }

    if (empty($validCharts)) {
        return ['ok' => false, 'error' => 'No valid org charts found in file'];
    }

    $created = 0;
    $updated = 0;
    $deleted = 0;

    $pdo->beginTransaction();
    try {
        if ($mode === 'replace') {
            $deleted = (int)$pdo->query("SELECT COUNT(*) FROM org_charts")->fetchColumn();
            $pdo->exec("DELETE FROM org_charts");
        }

        $findStmt = $pdo->prepare("SELECT id FROM org_charts WHERE LOWER(name) = LOWER(?) LIMIT 1");
        $updateStmt = $pdo->prepare(
            "UPDATE org_charts SET name = ?, subtitle = ?, tiers_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        );
        $insertStmt = $pdo->prepare(
            "INSERT INTO org_charts (name, subtitle, tiers_json) VALUES (?, ?, ?)"
        );

        foreach ($validCharts as $chart) {
            if ($mode === 'merge') {
                $findStmt->execute([$chart['name']]);
                $existingId = $findStmt->fetchColumn();
                if ($existingId !== false) {
                    $updateStmt->execute([$chart['name'], $chart['subtitle'], $chart['tiers_json'], (int)$existingId]);
                    $updated++;
                    continue;
                }
            }
            $insertStmt->execute([$chart['name'], $chart['subtitle'], $chart['tiers_json']]);
            $created++;
        }

        if (function_exists('touchDisplayboardLastUpdated')) {
            touchDisplayboardLastUpdated($pdo);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    return [
        'ok' => true,
        'stats' => [
            'created' => $created,
            'updated' => $updated,
            'skipped' => $skipped,
            'deleted' => $deleted,
            'total' => count($validCharts),
        ],
    ];
}

/**
 * Exports all flights and their grouped NCO/cadet members in the portable transfer envelope.
 *
 * @param PDO $pdo Database connection.
 * @return array Envelope ready for JSON encoding.
 */
function exportFlightsData(PDO $pdo): array {
    $stmtFlights = $pdo->query(
        "SELECT id, name, position, accent_color, sort_order
         FROM flights
         ORDER BY CASE position
            WHEN 'top' THEN 1
            WHEN 'left' THEN 2
            WHEN 'right' THEN 3
            ELSE 4
         END, sort_order ASC, id ASC"
    );
    $flightRows = $stmtFlights->fetchAll(PDO::FETCH_ASSOC);

    $stmtMembers = $pdo->query(
        "SELECT flight_id, member_type, rank, display_name, role_label, sort_order
         FROM flight_members
         ORDER BY sort_order ASC, display_name ASC, id ASC"
    );
    $memberRows = $stmtMembers->fetchAll(PDO::FETCH_ASSOC);

    $grouped = [];
    foreach ($memberRows as $m) {
        $fid = (int)$m['flight_id'];
        if (!isset($grouped[$fid])) {
            $grouped[$fid] = ['ncos' => [], 'cadets' => []];
        }
        $entry = [
            'rank' => (string)$m['rank'],
            'display_name' => (string)$m['display_name'],
            'role_label' => (string)($m['role_label'] ?? ''),
            'sort_order' => (int)$m['sort_order'],
        ];
        if ($m['member_type'] === 'nco') {
            $grouped[$fid]['ncos'][] = $entry;
        } else {
            $grouped[$fid]['cadets'][] = $entry;
        }
    }

    $flights = [];
    foreach ($flightRows as $f) {
        $fid = (int)$f['id'];
        $flights[] = [
            'name' => (string)$f['name'],
            'position' => (string)$f['position'],
            'accent_color' => (string)($f['accent_color'] ?? 'deep-blue'),
            'sort_order' => (int)$f['sort_order'],
            'ncos' => $grouped[$fid]['ncos'] ?? [],
            'cadets' => $grouped[$fid]['cadets'] ?? [],
        ];
    }

    return buildExportEnvelope('flights', ['flights' => $flights]);
}

/**
 * Imports flights and members from a transfer envelope, enforcing PERSEC Initial. Surname sanitization.
 *
 * Modes:
 * - 'merge': matches flights by case-insensitive name, updates metadata, skips duplicate members by display_name.
 * - 'replace': deletes all existing flights/members before inserting imported records.
 *
 * @param PDO    $pdo        Database connection.
 * @param array  $rawPayload Decoded JSON envelope.
 * @param string $mode       Import mode ('merge' or 'replace').
 * @return array{ok: bool, stats?: array, error?: string}
 */
function importFlightsData(PDO $pdo, array $rawPayload, string $mode = 'merge'): array {
    $mode = $mode === 'replace' ? 'replace' : 'merge';

    $extracted = extractImportData($rawPayload, 'flights');
    if (!$extracted['ok']) {
        return $extracted;
    }

    $rawFlights = $extracted['data']['flights'] ?? null;
    if (!is_array($rawFlights)) {
        return ['ok' => false, 'error' => 'Invalid flights export: missing flights list'];
    }

    $validFlights = [];
    foreach ($rawFlights as $rawFlight) {
        if (!is_array($rawFlight)) {
            continue;
        }
        $validation = sanitizeFlightPayload($rawFlight);
        if (!$validation['ok']) {
            continue;
        }
        $flightPayload = $validation['payload'];
        $members = [];

        foreach (['ncos' => 'nco', 'cadets' => 'cadet'] as $groupKey => $memberType) {
            $rawGroup = is_array($rawFlight[$groupKey] ?? null) ? $rawFlight[$groupKey] : [];
            foreach ($rawGroup as $rawMember) {
                if (!is_array($rawMember)) {
                    continue;
                }
                $mValidation = sanitizeFlightMemberPayload([
                    'flight_id' => 1, // placeholder during sanitization before real flight ID is known
                    'member_type' => $memberType,
                    'rank' => $rawMember['rank'] ?? ($memberType === 'nco' ? 'Sgt' : 'Cdt'),
                    'display_name' => $rawMember['display_name'] ?? '',
                    'role_label' => $rawMember['role_label'] ?? '',
                    'sort_order' => $rawMember['sort_order'] ?? 0,
                ]);
                if ($mValidation['ok']) {
                    $members[] = $mValidation['payload'];
                }
            }
        }

        $validFlights[] = [
            'flight' => $flightPayload,
            'members' => $members,
        ];
    }

    if (empty($validFlights)) {
        return ['ok' => false, 'error' => 'No valid flights found in file'];
    }

    $flightsCreated = 0;
    $flightsUpdated = 0;
    $flightsDeleted = 0;
    $membersAdded = 0;
    $membersSkipped = 0;

    $pdo->exec('PRAGMA foreign_keys = ON');
    $pdo->beginTransaction();
    try {
        if ($mode === 'replace') {
            $flightsDeleted = (int)$pdo->query("SELECT COUNT(*) FROM flights")->fetchColumn();
            $pdo->exec("DELETE FROM flights");
        }

        $findFlightStmt = $pdo->prepare("SELECT id FROM flights WHERE LOWER(name) = LOWER(?) LIMIT 1");
        $updateFlightStmt = $pdo->prepare(
            "UPDATE flights SET name = ?, position = ?, accent_color = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        );
        $insertFlightStmt = $pdo->prepare(
            "INSERT INTO flights (name, position, accent_color, sort_order) VALUES (?, ?, ?, ?)"
        );
        $checkMemberStmt = $pdo->prepare(
            "SELECT COUNT(*) FROM flight_members WHERE flight_id = ? AND LOWER(display_name) = LOWER(?)"
        );
        $insertMemberStmt = $pdo->prepare(
            "INSERT INTO flight_members (flight_id, member_type, rank, display_name, role_label, sort_order)
             VALUES (?, ?, ?, ?, ?, ?)"
        );

        foreach ($validFlights as $item) {
            $f = $item['flight'];
            $flightId = 0;
            if ($mode === 'merge') {
                $findFlightStmt->execute([$f['name']]);
                $existingId = $findFlightStmt->fetchColumn();
                if ($existingId !== false) {
                    $flightId = (int)$existingId;
                    $updateFlightStmt->execute([$f['name'], $f['position'], $f['accent_color'], $f['sort_order'], $flightId]);
                    $flightsUpdated++;
                }
            }
            if ($flightId === 0) {
                $insertFlightStmt->execute([$f['name'], $f['position'], $f['accent_color'], $f['sort_order']]);
                $flightId = (int)$pdo->lastInsertId();
                $flightsCreated++;
            }

            foreach ($item['members'] as $m) {
                if ($mode === 'merge') {
                    $checkMemberStmt->execute([$flightId, $m['display_name']]);
                    if ((int)$checkMemberStmt->fetchColumn() > 0) {
                        $membersSkipped++;
                        continue;
                    }
                }
                $insertMemberStmt->execute([
                    $flightId,
                    $m['member_type'],
                    $m['rank'],
                    $m['display_name'],
                    $m['role_label'],
                    $m['sort_order'],
                ]);
                $membersAdded++;
            }
        }

        if (function_exists('touchDisplayboardLastUpdated')) {
            touchDisplayboardLastUpdated($pdo);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    return [
        'ok' => true,
        'stats' => [
            'flights_created' => $flightsCreated,
            'flights_updated' => $flightsUpdated,
            'flights_deleted' => $flightsDeleted,
            'members_added' => $membersAdded,
            'members_skipped' => $membersSkipped,
        ],
    ];
}

/**
 * Exports all area map locations in the portable transfer envelope.
 *
 * @param PDO $pdo Database connection.
 * @return array Envelope ready for JSON encoding.
 */
function exportMapLocationsData(PDO $pdo): array {
    $stmt = $pdo->query(
        "SELECT name, short_label, category, latitude, longitude, logo_url, is_home, description, sort_order
         FROM map_locations
         ORDER BY is_home DESC, sort_order ASC, name ASC"
    );
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $locations = [];
    foreach ($rows as $row) {
        $locations[] = [
            'name' => (string)$row['name'],
            'short_label' => (string)($row['short_label'] ?? ''),
            'category' => (string)($row['category'] ?? 'Squadron'),
            'latitude' => (float)$row['latitude'],
            'longitude' => (float)$row['longitude'],
            'logo_url' => (string)($row['logo_url'] ?? ''),
            'is_home' => (int)$row['is_home'],
            'description' => (string)($row['description'] ?? ''),
            'sort_order' => (int)$row['sort_order'],
        ];
    }

    return buildExportEnvelope('map_locations', ['locations' => $locations]);
}

/**
 * Imports area map locations from a transfer envelope while ensuring at most one home location.
 *
 * @param PDO    $pdo        Database connection.
 * @param array  $rawPayload Decoded JSON envelope.
 * @param string $mode       Import mode ('merge' or 'replace').
 * @return array{ok: bool, stats?: array, error?: string}
 */
function importMapLocationsData(PDO $pdo, array $rawPayload, string $mode = 'merge'): array {
    $mode = $mode === 'replace' ? 'replace' : 'merge';

    $extracted = extractImportData($rawPayload, 'map_locations');
    if (!$extracted['ok']) {
        return $extracted;
    }

    $rawLocations = $extracted['data']['locations'] ?? null;
    if (!is_array($rawLocations) || empty($rawLocations)) {
        return ['ok' => false, 'error' => 'No valid map locations found in file'];
    }

    $validLocations = [];
    $skipped = 0;
    $hasHome = false;
    foreach ($rawLocations as $raw) {
        if (!is_array($raw)) {
            $skipped++;
            continue;
        }
        $validation = sanitizeMapLocationPayload($raw);
        if (!$validation['ok']) {
            $skipped++;
            continue;
        }
        $payload = $validation['payload'];
        $payload['logo_url'] = sanitizePortableImageUrl((string)($raw['logo_url'] ?? ''));

        if ($payload['is_home'] === 1) {
            if ($hasHome) {
                $payload['is_home'] = 0;
            } else {
                $hasHome = true;
            }
        }
        $validLocations[] = $payload;
    }

    if (empty($validLocations)) {
        return ['ok' => false, 'error' => 'No valid map locations found in file'];
    }

    $created = 0;
    $updated = 0;
    $deleted = 0;

    $pdo->beginTransaction();
    try {
        if ($mode === 'replace') {
            $deleted = (int)$pdo->query("SELECT COUNT(*) FROM map_locations")->fetchColumn();
            $pdo->exec("DELETE FROM map_locations");
        }

        if ($hasHome) {
            $pdo->exec("UPDATE map_locations SET is_home = 0");
        }

        $findStmt = $pdo->prepare("SELECT id FROM map_locations WHERE LOWER(name) = LOWER(?) LIMIT 1");
        $updateStmt = $pdo->prepare(
            "UPDATE map_locations
             SET name = ?, short_label = ?, category = ?, latitude = ?, longitude = ?, logo_url = ?, is_home = ?, description = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?"
        );
        $insertStmt = $pdo->prepare(
            "INSERT INTO map_locations (name, short_label, category, latitude, longitude, logo_url, is_home, description, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        );

        foreach ($validLocations as $loc) {
            if ($mode === 'merge') {
                $findStmt->execute([$loc['name']]);
                $existingId = $findStmt->fetchColumn();
                if ($existingId !== false) {
                    $updateStmt->execute([
                        $loc['name'],
                        $loc['short_label'],
                        $loc['category'],
                        $loc['latitude'],
                        $loc['longitude'],
                        $loc['logo_url'],
                        $loc['is_home'],
                        $loc['description'],
                        $loc['sort_order'],
                        (int)$existingId,
                    ]);
                    $updated++;
                    continue;
                }
            }
            $insertStmt->execute([
                $loc['name'],
                $loc['short_label'],
                $loc['category'],
                $loc['latitude'],
                $loc['longitude'],
                $loc['logo_url'],
                $loc['is_home'],
                $loc['description'],
                $loc['sort_order'],
            ]);
            $created++;
        }

        if (function_exists('touchDisplayboardLastUpdated')) {
            touchDisplayboardLastUpdated($pdo);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    return [
        'ok' => true,
        'stats' => [
            'created' => $created,
            'updated' => $updated,
            'skipped' => $skipped,
            'deleted' => $deleted,
        ],
    ];
}

/**
 * Normalizes a programme_config structure to canonical keys and types.
 *
 * @param array $cfg Raw programme config array.
 * @return array Sanitized config array.
 */
function sanitizeProgrammeConfig(array $cfg): array {
    $uniforms = [];
    foreach ((is_array($cfg['uniforms'] ?? null) ? $cfg['uniforms'] : []) as $item) {
        if (!is_array($item)) continue;
        $name = mb_substr(trim((string)($item['name'] ?? '')), 0, 100);
        if ($name === '') continue;
        $color = trim((string)($item['color'] ?? '#002F5F'));
        $uniforms[] = ['name' => $name, 'color' => $color !== '' ? mb_substr($color, 0, 30) : '#002F5F'];
    }

    $activityTypes = [];
    foreach ((is_array($cfg['activity_types'] ?? null) ? $cfg['activity_types'] : []) as $item) {
        if (!is_array($item)) continue;
        $name = mb_substr(trim((string)($item['name'] ?? '')), 0, 100);
        if ($name === '') continue;
        $color = trim((string)($item['color'] ?? '#879637'));
        $activityTypes[] = ['name' => $name, 'color' => $color !== '' ? mb_substr($color, 0, 30) : '#879637'];
    }

    $classifications = [];
    foreach ((is_array($cfg['classifications'] ?? null) ? $cfg['classifications'] : []) as $item) {
        if (!is_string($item) && !is_numeric($item)) continue;
        $val = mb_substr(trim((string)$item), 0, 100);
        if ($val !== '') $classifications[] = $val;
    }

    $paradeNights = [];
    $rawDays = is_array($cfg['parade_nights'] ?? null) ? $cfg['parade_nights'] : [];
    foreach (DATA_TRANSFER_WEEKDAYS as $day) {
        foreach ($rawDays as $rawDay) {
            if (is_string($rawDay) && strcasecmp(trim($rawDay), $day) === 0) {
                $paradeNights[] = $day;
                break;
            }
        }
    }

    $ranks = [];
    foreach ((is_array($cfg['ranks'] ?? null) ? $cfg['ranks'] : []) as $item) {
        if (!is_string($item) && !is_numeric($item)) continue;
        $val = mb_substr(trim((string)$item), 0, 40);
        if ($val !== '') $ranks[] = $val;
    }

    $staff = [];
    foreach ((is_array($cfg['staff'] ?? null) ? $cfg['staff'] : []) as $item) {
        if (!is_array($item)) continue;
        $name = mb_substr(trim((string)($item['name'] ?? '')), 0, 100);
        if ($name === '') continue;
        $rank = mb_substr(trim((string)($item['rank'] ?? '')), 0, 40);
        $staff[] = ['name' => $name, 'rank' => $rank];
    }

    return [
        'uniforms' => $uniforms,
        'parade_nights' => $paradeNights,
        'activity_types' => $activityTypes,
        'classifications' => $classifications,
        'ranks' => $ranks,
        'staff' => $staff,
    ];
}

/**
 * Merges an imported sanitized programme_config into an existing config without creating duplicates.
 *
 * @param array $existing Existing config from settings.
 * @param array $incoming Sanitized incoming config.
 * @return array Merged config.
 */
function mergeProgrammeConfigs(array $existing, array $incoming): array {
    $base = sanitizeProgrammeConfig($existing);

    // Uniforms & activity types: match case-insensitively by name, update color
    foreach (['uniforms', 'activity_types'] as $key) {
        $indexByName = [];
        foreach ($base[$key] as $idx => $entry) {
            $indexByName[mb_strtolower($entry['name'])] = $idx;
        }
        foreach ($incoming[$key] as $entry) {
            $lookup = mb_strtolower($entry['name']);
            if (isset($indexByName[$lookup])) {
                $base[$key][$indexByName[$lookup]]['color'] = $entry['color'];
            } else {
                $indexByName[$lookup] = count($base[$key]);
                $base[$key][] = $entry;
            }
        }
    }

    // Classifications & ranks: case-insensitive deduplication
    foreach (['classifications', 'ranks'] as $key) {
        $seen = [];
        foreach ($base[$key] as $val) {
            $seen[mb_strtolower($val)] = true;
        }
        foreach ($incoming[$key] as $val) {
            $lookup = mb_strtolower($val);
            if (!isset($seen[$lookup])) {
                $seen[$lookup] = true;
                $base[$key][] = $val;
            }
        }
    }

    // Parade nights: union ordered Monday..Sunday
    $daySet = [];
    foreach (array_merge($base['parade_nights'], $incoming['parade_nights']) as $day) {
        $daySet[$day] = true;
    }
    $mergedDays = [];
    foreach (DATA_TRANSFER_WEEKDAYS as $day) {
        if (isset($daySet[$day])) {
            $mergedDays[] = $day;
        }
    }
    $base['parade_nights'] = $mergedDays;

    // Staff: match case-insensitively by name, update rank
    $staffByName = [];
    foreach ($base['staff'] as $idx => $member) {
        $staffByName[mb_strtolower($member['name'])] = $idx;
    }
    foreach ($incoming['staff'] as $member) {
        $lookup = mb_strtolower($member['name']);
        if (isset($staffByName[$lookup])) {
            $base['staff'][$staffByName[$lookup]]['rank'] = $member['rank'];
        } else {
            $staffByName[$lookup] = count($base['staff']);
            $base['staff'][] = $member;
        }
    }

    return $base;
}

/**
 * Exports programme configuration, duty NCOs, and all monthly schedules (excluding autocomplete cache).
 *
 * @param PDO $pdo Database connection.
 * @return array Envelope ready for JSON encoding.
 */
function exportProgrammeData(PDO $pdo): array {
    $cfgStmt = $pdo->prepare("SELECT value FROM settings WHERE `key` = 'programme_config'");
    $cfgStmt->execute();
    $cfgRaw = $cfgStmt->fetchColumn();
    $cfgDecoded = $cfgRaw ? json_decode((string)$cfgRaw, true) : null;
    $config = sanitizeProgrammeConfig(is_array($cfgDecoded) ? $cfgDecoded : []);

    $ncoRows = $pdo->query("SELECT name, rank, sort_order FROM ncos ORDER BY sort_order ASC, rank, name")
        ->fetchAll(PDO::FETCH_ASSOC);
    $ncos = [];
    foreach ($ncoRows as $row) {
        $ncos[] = [
            'name' => (string)$row['name'],
            'rank' => (string)$row['rank'],
            'sort_order' => (int)$row['sort_order'],
        ];
    }

    $monthRows = $pdo->query("SELECT `key`, `value` FROM settings WHERE `key` LIKE 'programme_%'")
        ->fetchAll(PDO::FETCH_ASSOC);
    $sortableMonths = [];
    foreach ($monthRows as $row) {
        $key = (string)$row['key'];
        if (!preg_match('/^programme_(\d{4})_(1[0-2]|[1-9])$/', $key, $m)) {
            continue;
        }
        $decoded = json_decode((string)$row['value'], true);
        if (!is_array($decoded)) {
            continue;
        }
        $sortableMonths[] = [
            'year' => (int)$m[1],
            'month' => (int)$m[2],
            'month_key' => $m[1] . '_' . $m[2],
            'data' => $decoded,
        ];
    }
    usort($sortableMonths, static function (array $a, array $b): int {
        return ($a['year'] <=> $b['year']) ?: ($a['month'] <=> $b['month']);
    });

    $months = [];
    foreach ($sortableMonths as $entry) {
        $months[$entry['month_key']] = $entry['data'];
    }

    return buildExportEnvelope('programme', [
        'config' => $config,
        'ncos' => $ncos,
        'months' => empty($months) ? (object)[] : $months,
    ]);
}

/**
 * Imports programme configuration, duty NCOs, and/or monthly schedules from a transfer envelope.
 * Never deletes `programme_autocomplete_cache` or unrelated settings keys.
 *
 * @param PDO    $pdo        Database connection.
 * @param array  $rawPayload Decoded JSON envelope.
 * @param string $mode       Import mode ('merge' or 'replace').
 * @param array  $sections   Optional map of section toggles: ['config' => bool, 'ncos' => bool, 'months' => bool].
 * @return array{ok: bool, stats?: array, error?: string}
 */
function importProgrammeData(PDO $pdo, array $rawPayload, string $mode = 'merge', array $sections = []): array {
    $mode = $mode === 'replace' ? 'replace' : 'merge';

    $extracted = extractImportData($rawPayload, 'programme');
    if (!$extracted['ok']) {
        return $extracted;
    }

    $data = $extracted['data'];
    $importConfig = array_key_exists('config', $sections) ? (bool)$sections['config'] : array_key_exists('config', $data);
    $importNcos = array_key_exists('ncos', $sections) ? (bool)$sections['ncos'] : array_key_exists('ncos', $data);
    $importMonths = array_key_exists('months', $sections) ? (bool)$sections['months'] : array_key_exists('months', $data);

    $hasConfig = $importConfig && isset($data['config']) && is_array($data['config']);
    $hasNcos = $importNcos && isset($data['ncos']) && is_array($data['ncos']);
    $hasMonths = $importMonths && isset($data['months']) && is_array($data['months']);

    if (!$hasConfig && !$hasNcos && !$hasMonths) {
        return ['ok' => false, 'error' => 'Select at least one programme section present in the file'];
    }

    $configUpdated = false;
    $ncosAdded = 0;
    $ncosSkipped = 0;
    $ncosDeleted = 0;
    $monthsImported = 0;
    $monthsDeleted = 0;

    $pdo->beginTransaction();
    try {
        if ($hasConfig) {
            $incomingConfig = sanitizeProgrammeConfig($data['config']);
            if ($mode === 'merge') {
                $existingStmt = $pdo->prepare("SELECT value FROM settings WHERE `key` = 'programme_config'");
                $existingStmt->execute();
                $existingRaw = $existingStmt->fetchColumn();
                $existingDecoded = $existingRaw ? json_decode((string)$existingRaw, true) : [];
                $finalConfig = mergeProgrammeConfigs(
                    is_array($existingDecoded) ? $existingDecoded : [],
                    $incomingConfig
                );
            } else {
                $finalConfig = $incomingConfig;
            }

            $saveCfgStmt = $pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES ('programme_config', ?)");
            $saveCfgStmt->execute([json_encode($finalConfig)]);
            $configUpdated = true;
        }

        if ($hasNcos) {
            if ($mode === 'replace') {
                $ncosDeleted = (int)$pdo->query("SELECT COUNT(*) FROM ncos")->fetchColumn();
                $pdo->exec("DELETE FROM ncos");
            }

            $checkNcoStmt = $pdo->prepare(
                "SELECT id FROM ncos WHERE LOWER(name) = LOWER(?) AND LOWER(rank) = LOWER(?) LIMIT 1"
            );
            $insertNcoStmt = $pdo->prepare(
                "INSERT INTO ncos (name, rank, sort_order) VALUES (?, ?, ?)"
            );

            foreach ($data['ncos'] as $nco) {
                if (!is_array($nco)) {
                    $ncosSkipped++;
                    continue;
                }
                $name = mb_substr(trim((string)($nco['name'] ?? '')), 0, 100);
                $rank = mb_substr(trim((string)($nco['rank'] ?? '')), 0, 40);
                $sortOrder = isset($nco['sort_order']) && is_numeric($nco['sort_order']) ? (int)$nco['sort_order'] : 0;
                if ($name === '' || $rank === '') {
                    $ncosSkipped++;
                    continue;
                }
                if ($mode === 'merge') {
                    $checkNcoStmt->execute([$name, $rank]);
                    if ($checkNcoStmt->fetchColumn() !== false) {
                        $ncosSkipped++;
                        continue;
                    }
                }
                $insertNcoStmt->execute([$name, $rank, $sortOrder]);
                $ncosAdded++;
            }
        }

        if ($hasMonths) {
            if ($mode === 'replace') {
                $existingMonthKeys = $pdo->query("SELECT `key` FROM settings WHERE `key` LIKE 'programme_%'")
                    ->fetchAll(PDO::FETCH_COLUMN);
                $deleteKeyStmt = $pdo->prepare("DELETE FROM settings WHERE `key` = ?");
                foreach ($existingMonthKeys as $existingKey) {
                    if (preg_match('/^programme_(\d{4})_(1[0-2]|[1-9])$/', (string)$existingKey)) {
                        $deleteKeyStmt->execute([(string)$existingKey]);
                        $monthsDeleted++;
                    }
                }
            }

            $upsertMonthStmt = $pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)");
            foreach ($data['months'] as $monthKey => $monthData) {
                if (!is_array($monthData)) {
                    continue;
                }
                if (!preg_match('/^(\d{4})_(1[0-2]|[1-9])$/', (string)$monthKey, $m)) {
                    continue;
                }
                $year = (int)$m[1];
                $month = (int)$m[2];
                if ($year < 1970 || $year > 2100) {
                    continue;
                }
                $upsertMonthStmt->execute(["programme_{$year}_{$month}", json_encode($monthData)]);
                $monthsImported++;
            }
        }

        if (function_exists('touchDisplayboardLastUpdated')) {
            touchDisplayboardLastUpdated($pdo);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    return [
        'ok' => true,
        'stats' => [
            'config_updated' => $configUpdated,
            'ncos_added' => $ncosAdded,
            'ncos_skipped' => $ncosSkipped,
            'ncos_deleted' => $ncosDeleted,
            'months_imported' => $monthsImported,
            'months_deleted' => $monthsDeleted,
        ],
    ];
}

const DATA_TRANSFER_BUNDLE_MAX_FILES = 250;
const DATA_TRANSFER_BUNDLE_MAX_UNCOMPRESSED_BYTES = 26214400; // 25 MB
const DATA_TRANSFER_BUNDLE_MAX_IMAGE_BYTES = 5242880; // 5 MB

/**
 * Produces a lowercase filename-safe slug for ZIP bundle entries and download filenames.
 *
 * @param string $value Raw string (e.g. filename stem or chart name).
 * @return string Safe slug containing only [a-z0-9-], defaulting to 'asset'.
 */
function sanitizeBundleSlug(string $value): string {
    $slug = strtolower($value);
    $slug = str_replace('&', 'and', $slug);
    $slug = (string)preg_replace('/[^a-z0-9]+/', '-', $slug);
    $slug = trim($slug, '-');
    $slug = substr($slug, 0, 60);
    return $slug !== '' ? $slug : 'asset';
}

/**
 * Checks whether a ZIP entry name is safe against traversal and injection attacks.
 *
 * @param string $entryName Entry path inside the ZIP archive.
 * @return bool True if safe, false otherwise.
 */
function isSafeZipEntryName(string $entryName): bool {
    if ($entryName === '' || strpos($entryName, "\0") !== false || strpos($entryName, '\\') !== false) {
        return false;
    }
    if (substr($entryName, 0, 1) === '/' || strpos($entryName, '..') !== false) {
        return false;
    }
    return true;
}

/**
 * Checks whether the `images` table exists in the given SQLite PDO connection.
 *
 * @param PDO $pdo Database connection.
 * @return bool True if the `images` table exists.
 */
function imagesTableExists(PDO $pdo): bool {
    try {
        $stmt = $pdo->query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'images' LIMIT 1");
        return $stmt !== false && $stmt->fetchColumn() !== false;
    } catch (Throwable $e) {
        return false;
    }
}

/**
 * Collects unique local image files referenced by a `map_locations` or `org_charts` export envelope
 * and rewrites their references to portable flat paths under `assets/`.
 *
 * @param array  $envelope Standard export envelope containing `type` and `data`.
 * @param string $baseDir  Absolute path to the application root directory.
 * @return array{envelope: array, assets: array<string, string>} Rewritten envelope and map of zipPath => absSourcePath.
 */
function collectAndRewriteBundleAssets(array $envelope, string $baseDir): array {
    $realBase = realpath($baseDir);
    if ($realBase === false) {
        return ['envelope' => $envelope, 'assets' => []];
    }
    $basePrefix = rtrim($realBase, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;

    $assets = [];
    $sourceToZip = [];
    $usedZipPaths = [];

    $registerAsset = static function (string $rawUrl) use ($basePrefix, &$assets, &$sourceToZip, &$usedZipPaths): string {
        $trimmed = trim($rawUrl);
        if ($trimmed === '') {
            return '';
        }
        // Leave external http(s) URLs untouched
        if (preg_match('#^https?://#i', $trimmed)) {
            return $trimmed;
        }
        // Only package local relative paths inside uploads/, images/, or assets/
        if (!preg_match('#^(uploads|images|assets)/#i', $trimmed)) {
            return sanitizePortableImageUrl($trimmed);
        }
        if (strpos($trimmed, '..') !== false || preg_match('/[\x00-\x1F\x7F\\\\]/', $trimmed)) {
            return '';
        }

        $candidate = $basePrefix . ltrim($trimmed, '/');
        $realFile = realpath($candidate);
        if ($realFile === false || !is_file($realFile) || strpos($realFile, $basePrefix) !== 0) {
            return $trimmed;
        }

        if (isset($sourceToZip[$realFile])) {
            return $sourceToZip[$realFile];
        }

        $info = pathinfo($realFile);
        $stem = sanitizeBundleSlug($info['filename'] ?? 'image');
        $ext = strtolower((string)($info['extension'] ?? 'png'));
        if (!preg_match('/^[a-z0-9]{1,8}$/', $ext)) {
            $ext = 'png';
        }

        $zipPath = "assets/{$stem}.{$ext}";
        $suffix = 2;
        while (isset($usedZipPaths[$zipPath])) {
            $zipPath = "assets/{$stem}-{$suffix}.{$ext}";
            $suffix++;
        }

        $usedZipPaths[$zipPath] = true;
        $sourceToZip[$realFile] = $zipPath;
        $assets[$zipPath] = $realFile;
        return $zipPath;
    };

    $type = (string)($envelope['type'] ?? '');
    if ($type === 'map_locations' && isset($envelope['data']['locations']) && is_array($envelope['data']['locations'])) {
        foreach ($envelope['data']['locations'] as &$loc) {
            if (!is_array($loc)) {
                continue;
            }
            if (isset($loc['logo_url']) && is_string($loc['logo_url'])) {
                $loc['logo_url'] = $registerAsset($loc['logo_url']);
            }
        }
        unset($loc);
    } elseif ($type === 'org_charts' && isset($envelope['data']['charts']) && is_array($envelope['data']['charts'])) {
        foreach ($envelope['data']['charts'] as &$chart) {
            if (!is_array($chart) || !isset($chart['tiers']) || !is_array($chart['tiers'])) {
                continue;
            }
            foreach ($chart['tiers'] as &$tier) {
                if (!is_array($tier) || !isset($tier['members']) || !is_array($tier['members'])) {
                    continue;
                }
                foreach ($tier['members'] as &$member) {
                    if (!is_array($member)) {
                        continue;
                    }
                    if (isset($member['photoUrl']) && is_string($member['photoUrl'])) {
                        $member['photoUrl'] = $registerAsset($member['photoUrl']);
                    }
                }
                unset($member);
            }
            unset($tier);
        }
        unset($chart);
    }

    return [
        'envelope' => $envelope,
        'assets' => $assets,
    ];
}

/**
 * Writes a standard PKWARE `.zip` archive in pure PHP (using DEFLATE via zlib when smaller, else STORE).
 * Used as a fallback when PHP's `ext-zip` (`ZipArchive`) extension is not installed.
 *
 * @param string               $zipPath Destination path for the `.zip` file.
 * @param array<string,string> $entries Map of entry name => raw bytes.
 * @return bool True on success, false on failure.
 */
function writePurePhpZip(string $zipPath, array $entries): bool {
    $localData = '';
    $centralDir = '';
    $offset = 0;
    $count = 0;
    $canDeflate = function_exists('gzdeflate');

    foreach ($entries as $rawName => $rawBytes) {
        $name = (string)$rawName;
        $raw = (string)$rawBytes;
        $uncompSize = strlen($raw);
        $crc = crc32($raw) & 0xFFFFFFFF;
        $method = 0;
        $comp = $raw;

        if ($canDeflate && $uncompSize > 0) {
            $deflated = @gzdeflate($raw, 6);
            if ($deflated !== false && strlen($deflated) < $uncompSize) {
                $method = 8;
                $comp = $deflated;
            }
        }

        $compSize = strlen($comp);
        $nameLen = strlen($name);
        $flags = 0x0800; // UTF-8 filename flag

        $localHeader = pack(
            'a4vvvvvVVVvv',
            "\x50\x4b\x03\x04",
            20,
            $flags,
            $method,
            0,
            0x0021,
            $crc,
            $compSize,
            $uncompSize,
            $nameLen,
            0
        ) . $name;

        $centralHeader = pack(
            'a4vvvvvvVVVvvvvvVV',
            "\x50\x4b\x01\x02",
            20,
            20,
            $flags,
            $method,
            0,
            0x0021,
            $crc,
            $compSize,
            $uncompSize,
            $nameLen,
            0,
            0,
            0,
            0,
            0,
            $offset
        ) . $name;

        $localData .= $localHeader . $comp;
        $centralDir .= $centralHeader;
        $offset += strlen($localHeader) + $compSize;
        $count++;
    }

    $eocd = pack(
        'a4vvvvVVv',
        "\x50\x4b\x05\x06",
        0,
        0,
        $count,
        $count,
        strlen($centralDir),
        $offset,
        0
    );

    return @file_put_contents($zipPath, $localData . $centralDir . $eocd) !== false;
}

/**
 * Reads Central Directory metadata from a `.zip` archive in pure PHP without extracting entries.
 *
 * @param string $zipPath Path to the `.zip` archive.
 * @return array{ok: bool, entries?: array<int, array{name: string, size: int, comp_size: int, method: int, crc: int, local_offset: int}>, error?: string}
 */
function readPurePhpZipEntries(string $zipPath): array {
    if (!is_file($zipPath)) {
        return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
    }
    $fileSize = @filesize($zipPath);
    if ($fileSize === false || $fileSize < 22 || $fileSize > DATA_TRANSFER_BUNDLE_MAX_UNCOMPRESSED_BYTES) {
        return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
    }

    $fh = @fopen($zipPath, 'rb');
    if (!$fh) {
        return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
    }

    try {
        $tailSize = (int)min($fileSize, 65557);
        if (fseek($fh, $fileSize - $tailSize) !== 0) {
            return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
        }
        $tail = fread($fh, $tailSize);
        if ($tail === false || strlen($tail) < 22) {
            return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
        }

        $eocdPos = false;
        $searchFrom = strlen($tail) - 22;
        while ($searchFrom >= 0) {
            $pos = strrpos(substr($tail, 0, $searchFrom + 4), "\x50\x4b\x05\x06");
            if ($pos === false) {
                break;
            }
            if ($pos + 22 <= strlen($tail)) {
                $cand = unpack('a4sig/vdisk/vcdDisk/vdiskEntries/vtotalEntries/VcdSize/VcdOffset/vcommentLen', substr($tail, $pos, 22));
                if ($cand && ($pos + 22 + (int)$cand['commentLen']) === strlen($tail)) {
                    $eocdPos = $pos;
                    break;
                }
            }
            $searchFrom = $pos - 1;
        }

        if ($eocdPos === false) {
            return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
        }

        $eocd = unpack('a4sig/vdisk/vcdDisk/vdiskEntries/vtotalEntries/VcdSize/VcdOffset/vcommentLen', substr($tail, $eocdPos, 22));
        if (
            !$eocd
            || (int)$eocd['disk'] !== 0
            || (int)$eocd['cdDisk'] !== 0
            || (int)$eocd['totalEntries'] === 0xFFFF
            || (int)$eocd['cdSize'] === 0xFFFFFFFF
            || (int)$eocd['cdOffset'] === 0xFFFFFFFF
        ) {
            return ['ok' => false, 'error' => 'Invalid or unsupported ZIP bundle format.'];
        }

        $totalEntries = (int)$eocd['totalEntries'];
        if ($totalEntries > DATA_TRANSFER_BUNDLE_MAX_FILES) {
            return ['ok' => false, 'error' => 'ZIP bundle contains too many files.'];
        }

        $cdSize = (int)$eocd['cdSize'];
        $cdOffset = (int)$eocd['cdOffset'];
        if ($cdOffset < 0 || $cdSize < 0 || ($cdOffset + $cdSize) > $fileSize) {
            return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
        }

        if ($totalEntries === 0) {
            return ['ok' => true, 'entries' => []];
        }

        if (fseek($fh, $cdOffset) !== 0) {
            return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
        }
        $cdData = fread($fh, $cdSize);
        if ($cdData === false || strlen($cdData) !== $cdSize) {
            return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
        }

        $entries = [];
        $cursor = 0;
        for ($i = 0; $i < $totalEntries; $i++) {
            if ($cursor + 46 > $cdSize) {
                return ['ok' => false, 'error' => 'ZIP bundle contains an unreadable entry.'];
            }
            $hdr = unpack(
                'a4sig/vverMade/vverNeed/vflags/vmethod/vmtime/vmdate/Vcrc/VcompSize/VuncompSize/vnameLen/vextraLen/vcommentLen/vdiskStart/vintAttr/VextAttr/VlocalOffset',
                substr($cdData, $cursor, 46)
            );
            if (!$hdr || $hdr['sig'] !== "\x50\x4b\x01\x02") {
                return ['ok' => false, 'error' => 'ZIP bundle contains an unreadable entry.'];
            }
            if (((int)$hdr['flags'] & 1) !== 0) {
                return ['ok' => false, 'error' => 'Encrypted ZIP bundles are not supported.'];
            }
            if (
                (int)$hdr['compSize'] === 0xFFFFFFFF
                || (int)$hdr['uncompSize'] === 0xFFFFFFFF
                || (int)$hdr['localOffset'] === 0xFFFFFFFF
            ) {
                return ['ok' => false, 'error' => 'ZIP64 bundles are not supported.'];
            }

            $nameLen = (int)$hdr['nameLen'];
            $extraLen = (int)$hdr['extraLen'];
            $commentLen = (int)$hdr['commentLen'];
            $nextCursor = $cursor + 46 + $nameLen + $extraLen + $commentLen;
            if ($nextCursor > $cdSize) {
                return ['ok' => false, 'error' => 'ZIP bundle contains an unreadable entry.'];
            }

            $name = substr($cdData, $cursor + 46, $nameLen);
            $entries[] = [
                'name' => $name,
                'size' => (int)$hdr['uncompSize'],
                'comp_size' => (int)$hdr['compSize'],
                'method' => (int)$hdr['method'],
                'crc' => (int)$hdr['crc'],
                'local_offset' => (int)$hdr['localOffset'],
            ];
            $cursor = $nextCursor;
        }

        return ['ok' => true, 'entries' => $entries];
    } finally {
        fclose($fh);
    }
}

/**
 * Extracts and verifies (size + CRC-32) a single entry from a `.zip` archive in pure PHP.
 *
 * @param string $zipPath  Path to the `.zip` archive.
 * @param array  $entry    Entry metadata from `readPurePhpZipEntries()`.
 * @param int    $maxBytes Maximum allowed uncompressed byte length.
 * @return string|null Decompressed entry bytes, or null on error / mismatch.
 */
function extractPurePhpZipEntry(string $zipPath, array $entry, int $maxBytes): ?string {
    $expectedSize = (int)($entry['size'] ?? -1);
    $compSize = (int)($entry['comp_size'] ?? -1);
    $method = (int)($entry['method'] ?? -1);
    $localOffset = (int)($entry['local_offset'] ?? -1);
    $expectedCrc = (int)($entry['crc'] ?? 0) & 0xFFFFFFFF;

    if ($expectedSize < 0 || $expectedSize > $maxBytes || $compSize < 0 || $localOffset < 0) {
        return null;
    }

    $fh = @fopen($zipPath, 'rb');
    if (!$fh) {
        return null;
    }

    try {
        if (fseek($fh, $localOffset) !== 0) {
            return null;
        }
        $lhRaw = fread($fh, 30);
        if ($lhRaw === false || strlen($lhRaw) !== 30) {
            return null;
        }
        $lh = unpack('a4sig/vver/vflags/vmethod/vmtime/vmdate/Vcrc/VcompSize/VuncompSize/vnameLen/vextraLen', $lhRaw);
        if (!$lh || $lh['sig'] !== "\x50\x4b\x03\x04") {
            return null;
        }

        $skip = (int)$lh['nameLen'] + (int)$lh['extraLen'];
        if ($skip > 0 && fseek($fh, $skip, SEEK_CUR) !== 0) {
            return null;
        }

        $compressed = $compSize === 0 ? '' : fread($fh, $compSize);
        if ($compressed === false || strlen($compressed) !== $compSize) {
            return null;
        }

        if ($method === 0) {
            $raw = $compressed;
        } elseif ($method === 8) {
            if (!function_exists('gzinflate')) {
                return null;
            }
            $raw = @gzinflate($compressed, $maxBytes + 1);
            if ($raw === false || strlen($raw) > $maxBytes) {
                return null;
            }
        } else {
            return null;
        }

        if (strlen($raw) !== $expectedSize) {
            return null;
        }
        if ((crc32($raw) & 0xFFFFFFFF) !== $expectedCrc) {
            return null;
        }

        return $raw;
    } finally {
        fclose($fh);
    }
}

/**
 * Builds a portable `.zip` export bundle containing `data.json` and any local image assets under `assets/`.
 *
 * @param array  $envelope Export envelope built by `exportMapLocationsData()` or `exportOrgChartsData()`.
 * @param string $baseDir  Absolute path to the application root directory.
 * @param string $zipPath  Destination path for the generated ZIP archive.
 * @return array{ok: bool, image_count?: int, zip_path?: string, error?: string}
 */
function buildDataTransferZipBundle(array $envelope, string $baseDir, string $zipPath): array {
    $collected = collectAndRewriteBundleAssets($envelope, $baseDir);
    $rewrittenEnvelope = $collected['envelope'];
    $assets = $collected['assets'];

    $json = json_encode($rewrittenEnvelope, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if ($json === false) {
        return ['ok' => false, 'error' => 'Failed to encode data.json for ZIP export bundle.'];
    }

    if (class_exists('ZipArchive')) {
        $zip = new ZipArchive();
        $openRes = $zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        if ($openRes !== true) {
            return ['ok' => false, 'error' => 'Failed to create ZIP export bundle.'];
        }

        if (!$zip->addFromString('data.json', $json)) {
            $zip->close();
            @unlink($zipPath);
            return ['ok' => false, 'error' => 'Failed to write data.json to ZIP export bundle.'];
        }

        foreach ($assets as $entryPath => $absPath) {
            if (!$zip->addFile($absPath, $entryPath)) {
                $zip->close();
                @unlink($zipPath);
                return ['ok' => false, 'error' => "Failed to add asset '{$entryPath}' to ZIP export bundle."];
            }
        }

        $zip->close();
    } else {
        $entries = ['data.json' => $json];
        foreach ($assets as $entryPath => $absPath) {
            $bytes = @file_get_contents($absPath);
            if ($bytes === false) {
                return ['ok' => false, 'error' => "Failed to read asset '{$entryPath}' for ZIP export bundle."];
            }
            $entries[$entryPath] = $bytes;
        }
        if (!writePurePhpZip($zipPath, $entries)) {
            @unlink($zipPath);
            return ['ok' => false, 'error' => 'Failed to create ZIP export bundle.'];
        }
    }

    return [
        'ok' => true,
        'image_count' => count($assets),
        'zip_path' => $zipPath,
    ];
}

/**
 * Collects unique `assets/<filename>` references present inside a decoded export envelope.
 *
 * @param array  $payload      Decoded export envelope.
 * @param string $expectedType Element type ('map_locations' or 'org_charts').
 * @return string[] Unique list of referenced `assets/...` paths.
 */
function collectReferencedBundleAssetPaths(array $payload, string $expectedType): array {
    $refs = [];
    $addRef = static function ($url) use (&$refs): void {
        if (!is_string($url)) {
            return;
        }
        $trimmed = trim($url);
        if (strpos($trimmed, 'assets/') === 0) {
            $refs[$trimmed] = true;
        }
    };

    if ($expectedType === 'map_locations' && isset($payload['data']['locations']) && is_array($payload['data']['locations'])) {
        foreach ($payload['data']['locations'] as $loc) {
            if (is_array($loc)) {
                $addRef($loc['logo_url'] ?? '');
            }
        }
    } elseif ($expectedType === 'org_charts' && isset($payload['data']['charts']) && is_array($payload['data']['charts'])) {
        foreach ($payload['data']['charts'] as $chart) {
            if (!is_array($chart) || !is_array($chart['tiers'] ?? null)) {
                continue;
            }
            foreach ($chart['tiers'] as $tier) {
                if (!is_array($tier) || !is_array($tier['members'] ?? null)) {
                    continue;
                }
                foreach ($tier['members'] as $member) {
                    if (is_array($member)) {
                        $addRef($member['photoUrl'] ?? '');
                    }
                }
            }
        }
    }

    return array_keys($refs);
}

/**
 * Safely validates and inspects an uploaded `.zip` data-transfer bundle without writing to disk or DB.
 *
 * @param string $zipPath      Path to the uploaded `.zip` archive.
 * @param string $expectedType Expected element type ('map_locations' or 'org_charts').
 * @return array{ok: bool, payload?: array, bundled_images?: int, error?: string}
 */
function inspectDataTransferZipBundle(string $zipPath, string $expectedType): array {
    if (!is_file($zipPath)) {
        return ['ok' => false, 'error' => 'Uploaded bundle file could not be read.'];
    }

    $zip = null;
    $entries = [];
    $entryByName = [];

    if (class_exists('ZipArchive')) {
        $zip = new ZipArchive();
        if ($zip->open($zipPath) !== true) {
            return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
        }
        if ($zip->numFiles > DATA_TRANSFER_BUNDLE_MAX_FILES) {
            $zip->close();
            return ['ok' => false, 'error' => 'ZIP bundle contains too many files.'];
        }
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $stat = $zip->statIndex($i);
            if (!$stat || !isset($stat['name'])) {
                $zip->close();
                return ['ok' => false, 'error' => 'ZIP bundle contains an unreadable entry.'];
            }
            $entries[] = [
                'name' => (string)$stat['name'],
                'size' => (int)($stat['size'] ?? 0),
                'index' => $i,
            ];
        }
    } else {
        $parsed = readPurePhpZipEntries($zipPath);
        if (!$parsed['ok']) {
            return $parsed;
        }
        $entries = $parsed['entries'];
    }

    try {
        $totalUncompressed = 0;
        foreach ($entries as $entry) {
            $name = (string)$entry['name'];
            if (!isSafeZipEntryName($name)) {
                return ['ok' => false, 'error' => 'ZIP bundle contains an unsafe file path.'];
            }
            $totalUncompressed += (int)($entry['size'] ?? 0);
            if ($totalUncompressed > DATA_TRANSFER_BUNDLE_MAX_UNCOMPRESSED_BYTES) {
                return ['ok' => false, 'error' => 'ZIP bundle exceeds the maximum allowed uncompressed size (25 MB).'];
            }
            $entryByName[$name] = $entry;
        }

        if (!isset($entryByName['data.json'])) {
            return ['ok' => false, 'error' => 'ZIP bundle is missing data.json.'];
        }

        $dataEntry = $entryByName['data.json'];
        if ((int)($dataEntry['size'] ?? 0) > DATA_TRANSFER_BUNDLE_MAX_IMAGE_BYTES) {
            return ['ok' => false, 'error' => 'ZIP bundle data.json is too large or unreadable.'];
        }

        $rawJson = $zip !== null
            ? $zip->getFromIndex((int)$dataEntry['index'])
            : extractPurePhpZipEntry($zipPath, $dataEntry, DATA_TRANSFER_BUNDLE_MAX_IMAGE_BYTES);
        if ($rawJson === false || $rawJson === null) {
            return ['ok' => false, 'error' => 'Could not read data.json from ZIP bundle.'];
        }

        $decoded = json_decode($rawJson, true);
        if (!is_array($decoded)) {
            return ['ok' => false, 'error' => 'data.json inside the ZIP bundle is not valid JSON.'];
        }

        $validation = extractImportData($decoded, $expectedType);
        if (!$validation['ok']) {
            return $validation;
        }

        $referenced = collectReferencedBundleAssetPaths($decoded, $expectedType);
        $presentImages = 0;
        foreach ($referenced as $assetPath) {
            if (preg_match('#^assets/[A-Za-z0-9._-]+$#', $assetPath) && isset($entryByName[$assetPath])) {
                $presentImages++;
            }
        }

        return [
            'ok' => true,
            'payload' => $decoded,
            'bundled_images' => $presentImages,
        ];
    } finally {
        if ($zip !== null) {
            $zip->close();
        }
    }
}

/**
 * Extracts, validates, deduplicates (by SHA-256 content hash), and saves bundled images from a `.zip`
 * archive into `$uploadDir`, rewriting referenced `assets/...` paths to `uploads/<filename>`.
 *
 * @param PDO    $pdo          Database connection (inserts into `images` table if present).
 * @param string $zipPath      Path to the uploaded `.zip` archive.
 * @param array  $payload      Decoded export envelope from `inspectDataTransferZipBundle()`.
 * @param string $expectedType Element type ('map_locations' or 'org_charts').
 * @param string $uploadDir    Destination uploads directory on disk.
 * @param array  $options      Optional overrides (`['tags' => ..., 'description' => ...]`).
 * @return array{ok: bool, payload?: array, images_imported?: int, images_reused?: int, images_skipped?: int, error?: string}
 */
function materializeBundleImages(PDO $pdo, string $zipPath, array $payload, string $expectedType, string $uploadDir, array $options = []): array {
    $zip = null;
    $pureEntriesByName = [];

    if (class_exists('ZipArchive')) {
        $zip = new ZipArchive();
        if ($zip->open($zipPath) !== true) {
            return ['ok' => false, 'error' => 'Invalid or corrupted ZIP bundle file.'];
        }
    } else {
        $parsed = readPurePhpZipEntries($zipPath);
        if (!$parsed['ok']) {
            return $parsed;
        }
        foreach ($parsed['entries'] as $entry) {
            $pureEntriesByName[(string)$entry['name']] = $entry;
        }
    }

    try {
        $targetDir = rtrim($uploadDir, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
        if (!is_dir($targetDir) && !@mkdir($targetDir, 0755, true) && !is_dir($targetDir)) {
            return ['ok' => false, 'error' => 'Could not create uploads directory for imported images.'];
        }

        $hasImagesTable = imagesTableExists($pdo);
        $findImgStmt = $hasImagesTable ? $pdo->prepare('SELECT id FROM images WHERE filename = ? LIMIT 1') : null;
        $insertImgStmt = $hasImagesTable ? $pdo->prepare('INSERT INTO images (filename, title, description, tags) VALUES (?, ?, ?, ?)') : null;

        $defaultTags = $options['tags'] ?? ($expectedType === 'org_charts' ? '["org-portrait"]' : '["map-badge"]');
        $defaultDesc = (string)($options['description'] ?? ($expectedType === 'org_charts' ? 'Imported org chart portrait' : 'Imported area map crest'));

        $assetToUploadUrl = [];
        $imagesImported = 0;
        $imagesReused = 0;
        $imagesSkipped = 0;

        $readAssetBytes = static function (string $trimmed) use ($zip, $zipPath, $pureEntriesByName): ?string {
            if ($zip !== null) {
                $stat = $zip->statName($trimmed);
                if (!$stat || (int)($stat['size'] ?? 0) <= 0 || (int)($stat['size'] ?? 0) > DATA_TRANSFER_BUNDLE_MAX_IMAGE_BYTES) {
                    return null;
                }
                $bytes = $zip->getFromName($trimmed);
                return $bytes === false ? null : $bytes;
            }
            if (!isset($pureEntriesByName[$trimmed])) {
                return null;
            }
            $entry = $pureEntriesByName[$trimmed];
            if ((int)($entry['size'] ?? 0) <= 0 || (int)($entry['size'] ?? 0) > DATA_TRANSFER_BUNDLE_MAX_IMAGE_BYTES) {
                return null;
            }
            return extractPurePhpZipEntry($zipPath, $entry, DATA_TRANSFER_BUNDLE_MAX_IMAGE_BYTES);
        };

        $resolveAsset = static function (string $assetPath, string $title) use (
            $readAssetBytes,
            $targetDir,
            $hasImagesTable,
            $findImgStmt,
            $insertImgStmt,
            $defaultTags,
            $defaultDesc,
            &$assetToUploadUrl,
            &$imagesImported,
            &$imagesReused,
            &$imagesSkipped
        ): string {
            $trimmed = trim($assetPath);
            if (strpos($trimmed, 'assets/') !== 0) {
                return $trimmed;
            }
            if (isset($assetToUploadUrl[$trimmed])) {
                return $assetToUploadUrl[$trimmed];
            }
            if (!preg_match('#^assets/[A-Za-z0-9._-]+$#', $trimmed)) {
                $assetToUploadUrl[$trimmed] = '';
                $imagesSkipped++;
                return '';
            }

            $bytes = $readAssetBytes($trimmed);
            if ($bytes === null || strlen($bytes) === 0 || strlen($bytes) > DATA_TRANSFER_BUNDLE_MAX_IMAGE_BYTES) {
                $assetToUploadUrl[$trimmed] = '';
                $imagesSkipped++;
                return '';
            }

            $tmpFile = tempnam(sys_get_temp_dir(), 'sqn_img_');
            if ($tmpFile === false) {
                $assetToUploadUrl[$trimmed] = '';
                $imagesSkipped++;
                return '';
            }

            try {
                if (file_put_contents($tmpFile, $bytes) === false) {
                    $assetToUploadUrl[$trimmed] = '';
                    $imagesSkipped++;
                    return '';
                }

                $ext = validateImageFile($tmpFile, strlen($bytes), DATA_TRANSFER_BUNDLE_MAX_IMAGE_BYTES);
                if ($ext === null) {
                    $assetToUploadUrl[$trimmed] = '';
                    $imagesSkipped++;
                    return '';
                }

                $hash = substr(hash('sha256', $bytes), 0, 16);
                $filename = 'bundle_' . $hash . '.' . $ext;
                $destPath = $targetDir . $filename;
                $thumbPath = $targetDir . 'thumb_' . $filename;

                if (is_file($destPath)) {
                    $imagesReused++;
                } else {
                    if (!@copy($tmpFile, $destPath)) {
                        $assetToUploadUrl[$trimmed] = '';
                        $imagesSkipped++;
                        return '';
                    }
                    if (function_exists('generateThumbnail')) {
                        generateThumbnail($destPath, $thumbPath);
                    }
                    $imagesImported++;
                }

                if ($hasImagesTable && $findImgStmt && $insertImgStmt) {
                    $findImgStmt->execute([$filename]);
                    if ($findImgStmt->fetchColumn() === false) {
                        $safeTitle = trim($title) !== '' ? mb_substr(trim($title), 0, 120) : pathinfo($trimmed, PATHINFO_FILENAME);
                        $insertImgStmt->execute([$filename, $safeTitle, $defaultDesc, (string)$defaultTags]);
                    }
                }

                $uploadUrl = 'uploads/' . $filename;
                $assetToUploadUrl[$trimmed] = $uploadUrl;
                return $uploadUrl;
            } finally {
                @unlink($tmpFile);
            }
        };

        if ($expectedType === 'map_locations' && isset($payload['data']['locations']) && is_array($payload['data']['locations'])) {
            foreach ($payload['data']['locations'] as &$loc) {
                if (!is_array($loc)) {
                    continue;
                }
                if (isset($loc['logo_url']) && is_string($loc['logo_url']) && strpos(trim($loc['logo_url']), 'assets/') === 0) {
                    $loc['logo_url'] = $resolveAsset($loc['logo_url'], (string)($loc['name'] ?? ''));
                }
            }
            unset($loc);
        } elseif ($expectedType === 'org_charts' && isset($payload['data']['charts']) && is_array($payload['data']['charts'])) {
            foreach ($payload['data']['charts'] as &$chart) {
                if (!is_array($chart) || !isset($chart['tiers']) || !is_array($chart['tiers'])) {
                    continue;
                }
                foreach ($chart['tiers'] as &$tier) {
                    if (!is_array($tier) || !isset($tier['members']) || !is_array($tier['members'])) {
                        continue;
                    }
                    foreach ($tier['members'] as &$member) {
                        if (!is_array($member)) {
                            continue;
                        }
                        if (isset($member['photoUrl']) && is_string($member['photoUrl']) && strpos(trim($member['photoUrl']), 'assets/') === 0) {
                            $label = trim(((string)($member['rank'] ?? '')) . ' ' . ((string)($member['name'] ?? '')));
                            $member['photoUrl'] = $resolveAsset($member['photoUrl'], $label);
                        }
                    }
                    unset($member);
                }
                unset($tier);
            }
            unset($chart);
        }

        return [
            'ok' => true,
            'payload' => $payload,
            'images_imported' => $imagesImported,
            'images_reused' => $imagesReused,
            'images_skipped' => $imagesSkipped,
        ];
    } finally {
        if ($zip !== null) {
            $zip->close();
        }
    }
}

/**
 * Streams a temporary `.zip` bundle as an HTTP file download, removes the temp file, and exits.
 *
 * @param string $zipPath          Absolute path to the generated ZIP file.
 * @param string $downloadFilename Suggested filename for the browser download.
 * @return void
 */
function sendZipFileDownload(string $zipPath, string $downloadFilename): void {
    $safeName = (string)preg_replace('/[^A-Za-z0-9._-]/', '-', basename($downloadFilename));
    if ($safeName === '' || substr(strtolower($safeName), -4) !== '.zip') {
        $safeName = 'export-bundle.zip';
    }

    if (ob_get_level() > 0) {
        ob_end_clean();
    }

    header('Content-Type: application/zip');
    header('Content-Disposition: attachment; filename="' . $safeName . '"');
    header('Content-Length: ' . (string)filesize($zipPath));
    header('Cache-Control: no-store, no-cache, must-revalidate');
    header('Pragma: no-cache');
    readfile($zipPath);
    @unlink($zipPath);
    exit;
}

/**
 * Safely resolves an example data filename inside `$exampleDir` to an absolute path.
 *
 * @param string $exampleDir Absolute path to the `example_data/` directory.
 * @param string $filename   Requested single-segment filename (`.json` or `.zip`).
 * @return string|null Resolved absolute path, or null if invalid or missing.
 */
function resolveExampleDataFile(string $exampleDir, string $filename): ?string {
    if (!preg_match('/^[A-Za-z0-9._-]+\.(json|zip)$/i', $filename)) {
        return null;
    }
    $realDir = realpath($exampleDir);
    if ($realDir === false || !is_dir($realDir)) {
        return null;
    }
    $dirPrefix = rtrim($realDir, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
    $realFile = realpath($dirPrefix . $filename);
    if ($realFile === false || !is_file($realFile)) {
        return null;
    }
    if (dirname($realFile) !== $realDir) {
        return null;
    }
    return $realFile;
}

/**
 * Formats an example filename (e.g. `uk-raf-stations-map-bundle.zip`) into a human-readable label.
 *
 * @param string $filename Example file basename.
 * @return string Formatted display label.
 */
function formatExampleFileLabel(string $filename): string {
    $stem = (string)preg_replace('/\.(json|zip)$/i', '', $filename);
    $parts = preg_split('/[-_]+/', $stem) ?: [];
    $acronyms = ['uk' => 'UK', 'raf' => 'RAF', 'nco' => 'NCO', 'snco' => 'SNCO', 'atc' => 'ATC', 'rafac' => 'RAFAC'];
    $words = [];
    foreach ($parts as $part) {
        if ($part === '') {
            continue;
        }
        $lower = strtolower($part);
        $words[] = $acronyms[$lower] ?? ucfirst($lower);
    }
    return $words ? implode(' ', $words) : $filename;
}

/**
 * Builds a concise one-line summary for an example data payload.
 *
 * @param array  $payload       Decoded export envelope.
 * @param string $expectedType  Element type ('map_locations', 'org_charts', 'flights', 'programme').
 * @param int    $bundledImages Count of bundled images (for `.zip` bundles).
 * @return string Summary string.
 */
function summarizeExamplePayload(array $payload, string $expectedType, int $bundledImages = 0): string {
    $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
    $parts = [];

    if ($expectedType === 'map_locations') {
        $locs = is_array($data['locations'] ?? null) ? $data['locations'] : [];
        $count = count($locs);
        $parts[] = "{$count} location" . ($count === 1 ? '' : 's');
    } elseif ($expectedType === 'org_charts') {
        $charts = is_array($data['charts'] ?? null) ? $data['charts'] : [];
        $chartCount = count($charts);
        $people = 0;
        foreach ($charts as $c) {
            if (!is_array($c) || !is_array($c['tiers'] ?? null)) {
                continue;
            }
            foreach ($c['tiers'] as $t) {
                if (is_array($t) && is_array($t['members'] ?? null)) {
                    $people += count($t['members']);
                }
            }
        }
        $parts[] = "{$chartCount} chart" . ($chartCount === 1 ? '' : 's');
        $parts[] = "{$people} " . ($people === 1 ? 'person' : 'people');
    } elseif ($expectedType === 'flights') {
        $flights = is_array($data['flights'] ?? null) ? $data['flights'] : [];
        $count = count($flights);
        $parts[] = "{$count} flight" . ($count === 1 ? '' : 's');
    } elseif ($expectedType === 'programme') {
        if (is_array($data['config'] ?? null)) {
            $parts[] = 'settings';
        }
        if (is_array($data['ncos'] ?? null)) {
            $parts[] = count($data['ncos']) . ' NCOs';
        }
        if (is_array($data['months'] ?? null)) {
            $mCount = count($data['months']);
            $parts[] = "{$mCount} month" . ($mCount === 1 ? '' : 's');
        }
    }

    if ($bundledImages > 0) {
        $parts[] = "{$bundledImages} image" . ($bundledImages === 1 ? '' : 's');
    }

    return implode(' · ', $parts);
}

/**
 * Scans `$exampleDir` and returns validated example `.zip` and `.json` files matching `$expectedType`.
 *
 * @param string $exampleDir   Absolute path to the `example_data/` directory.
 * @param string $expectedType Element type ('map_locations', 'org_charts', 'flights', 'programme').
 * @return array<int, array{filename: string, label: string, format: string, size_bytes: int, bundled_images: int, summary: string}>
 */
function listExampleDataFiles(string $exampleDir, string $expectedType): array {
    $realDir = realpath($exampleDir);
    if ($realDir === false || !is_dir($realDir)) {
        return [];
    }

    $entries = @scandir($realDir);
    if (!is_array($entries)) {
        return [];
    }

    $acceptZip = in_array($expectedType, ['map_locations', 'org_charts'], true);
    $results = [];

    foreach ($entries as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        $absPath = resolveExampleDataFile($realDir, $entry);
        if ($absPath === null) {
            continue;
        }

        $ext = strtolower(pathinfo($entry, PATHINFO_EXTENSION));
        if ($ext === 'zip') {
            if (!$acceptZip) {
                continue;
            }
            $inspect = inspectDataTransferZipBundle($absPath, $expectedType);
            if (!$inspect['ok']) {
                continue;
            }
            $bundledImages = (int)($inspect['bundled_images'] ?? 0);
            $results[] = [
                'filename' => $entry,
                'label' => formatExampleFileLabel($entry),
                'format' => 'zip',
                'size_bytes' => (int)(@filesize($absPath) ?: 0),
                'bundled_images' => $bundledImages,
                'summary' => summarizeExamplePayload($inspect['payload'], $expectedType, $bundledImages),
            ];
        } elseif ($ext === 'json') {
            $raw = @file_get_contents($absPath);
            if ($raw === false) {
                continue;
            }
            $decoded = json_decode($raw, true);
            if (!is_array($decoded)) {
                continue;
            }
            $validation = extractImportData($decoded, $expectedType);
            if (!$validation['ok']) {
                continue;
            }
            $results[] = [
                'filename' => $entry,
                'label' => formatExampleFileLabel($entry),
                'format' => 'json',
                'size_bytes' => (int)(@filesize($absPath) ?: 0),
                'bundled_images' => 0,
                'summary' => summarizeExamplePayload($decoded, $expectedType, 0),
            ];
        }
    }

    usort($results, static function (array $a, array $b): int {
        if ($a['format'] !== $b['format']) {
            return $a['format'] === 'zip' ? -1 : 1;
        }
        return strcmp($a['filename'], $b['filename']);
    });

    return $results;
}


