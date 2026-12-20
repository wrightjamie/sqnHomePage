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
