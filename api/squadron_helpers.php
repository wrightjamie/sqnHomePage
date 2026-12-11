<?php
// api/squadron_helpers.php

const MAP_LOCATION_CATEGORIES = ['Squadron', 'RAF Station', 'Training Centre', 'Other'];

/**
 * Normalizes a map location category against the canonical allowlist.
 *
 * @param string $category Raw category string.
 * @return string Canonical category ('Squadron', 'RAF Station', 'Training Centre', or 'Other').
 */
function normalizeMapLocationCategory(string $category): string {
    $trimmed = trim($category);
    if ($trimmed === '') {
        return 'Squadron';
    }
    foreach (MAP_LOCATION_CATEGORIES as $allowed) {
        if (strcasecmp($trimmed, $allowed) === 0) {
            return $allowed;
        }
    }
    return 'Other';
}

/**
 * Validates and sanitizes a map location payload for insert/update.
 *
 * @param array $data Raw request payload.
 * @return array{ok: bool, error?: string, payload?: array}
 */
function sanitizeMapLocationPayload(array $data): array {
    $name = trim((string)($data['name'] ?? ''));
    if ($name === '') {
        return ['ok' => false, 'error' => 'Location name is required'];
    }

    $rawLat = $data['latitude'] ?? null;
    $rawLng = $data['longitude'] ?? null;
    if (!is_numeric($rawLat) || !is_numeric($rawLng)) {
        return ['ok' => false, 'error' => 'Valid latitude and longitude are required'];
    }

    $lat = round((float)$rawLat, 6);
    $lng = round((float)$rawLng, 6);
    if ($lat < -90.0 || $lat > 90.0 || $lng < -180.0 || $lng > 180.0) {
        return ['ok' => false, 'error' => 'Latitude must be between -90 and 90, longitude between -180 and 180'];
    }

    $shortLabel = trim((string)($data['short_label'] ?? ''));
    $category = normalizeMapLocationCategory((string)($data['category'] ?? 'Squadron'));
    $isHome = filter_var($data['is_home'] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
    $rawDescription = (string)($data['description'] ?? '');
    $description = function_exists('sanitizeRichHtml')
        ? sanitizeRichHtml($rawDescription)
        : strip_tags($rawDescription);
    $sortOrder = isset($data['sort_order']) && is_numeric($data['sort_order'])
        ? (int)$data['sort_order']
        : 0;

    return [
        'ok' => true,
        'payload' => [
            'name' => mb_substr($name, 0, 120),
            'short_label' => mb_substr($shortLabel, 0, 40),
            'category' => $category,
            'latitude' => $lat,
            'longitude' => $lng,
            'is_home' => $isHome,
            'description' => $description,
            'sort_order' => $sortOrder
        ]
    ];
}

/**
 * Normalizes the JSON content payload for an Area Map slide.
 *
 * @param array $data Raw slide payload.
 * @return array Normalized map slide content fields.
 */
function buildMapSlideContent(array $data): array {
    $locationIds = [];
    if (isset($data['locationIds']) && is_array($data['locationIds'])) {
        foreach ($data['locationIds'] as $rawId) {
            $id = (int)$rawId;
            if ($id > 0 && !in_array($id, $locationIds, true)) {
                $locationIds[] = $id;
            }
        }
    }

    $defaultLat = 52.8;
    $defaultLng = -1.5;
    $rawCentre = is_array($data['centre'] ?? null) ? $data['centre'] : [];
    $lat = isset($rawCentre['lat']) && is_numeric($rawCentre['lat']) ? (float)$rawCentre['lat'] : $defaultLat;
    $lng = isset($rawCentre['lng']) && is_numeric($rawCentre['lng']) ? (float)$rawCentre['lng'] : $defaultLng;
    $lat = max(-90.0, min(90.0, round($lat, 6)));
    $lng = max(-180.0, min(180.0, round($lng, 6)));

    $zoom = isset($data['zoom']) && is_numeric($data['zoom']) ? (int)$data['zoom'] : 6;
    $zoom = max(3, min(18, $zoom));

    $bounds = null;
    if (is_array($data['bounds'] ?? null)) {
        $b = $data['bounds'];
        if (
            isset($b['north'], $b['south'], $b['east'], $b['west'])
            && is_numeric($b['north']) && is_numeric($b['south'])
            && is_numeric($b['east']) && is_numeric($b['west'])
        ) {
            $north = max(-90.0, min(90.0, round((float)$b['north'], 6)));
            $south = max(-90.0, min(90.0, round((float)$b['south'], 6)));
            $east = max(-180.0, min(180.0, round((float)$b['east'], 6)));
            $west = max(-180.0, min(180.0, round((float)$b['west'], 6)));
            if ($north > $south && $east !== $west) {
                $bounds = [
                    'north' => $north,
                    'south' => $south,
                    'east' => $east,
                    'west' => $west
                ];
            }
        }
    }

    $title = trim((string)($data['title'] ?? ''));
    return [
        'title' => $title !== '' ? $title : 'Area Map',
        'locationIds' => $locationIds,
        'centre' => ['lat' => $lat, 'lng' => $lng],
        'zoom' => $zoom,
        'bounds' => $bounds,
        'autoFit' => array_key_exists('autoFit', $data) ? (bool)$data['autoFit'] : true,
        'showLabels' => array_key_exists('showLabels', $data) ? (bool)$data['showLabels'] : true,
        'showFeaturedCard' => array_key_exists('showFeaturedCard', $data) ? (bool)$data['showFeaturedCard'] : true
    ];
}

const ORG_CHART_ACCENTS = ['gold', 'deep-blue', 'light-blue', 'red'];

/**
 * Sanitizes an array of Org Chart tiers and their members.
 *
 * @param array $tiers Raw tiers array.
 * @return array Sanitized tiers array.
 */
function sanitizeOrgChartTiers(array $tiers): array {
    $clean = [];
    foreach ($tiers as $tier) {
        if (!is_array($tier)) continue;
        $title = mb_substr(trim((string)($tier['title'] ?? '')), 0, 100);
        $rawAccent = strtolower(trim((string)($tier['accent'] ?? 'deep-blue')));
        $accent = in_array($rawAccent, ORG_CHART_ACCENTS, true) ? $rawAccent : 'deep-blue';

        $members = [];
        $rawMembers = is_array($tier['members'] ?? null) ? $tier['members'] : [];
        foreach ($rawMembers as $m) {
            if (!is_array($m)) continue;
            $name = mb_substr(trim((string)($m['name'] ?? '')), 0, 100);
            $role = mb_substr(trim((string)($m['role'] ?? '')), 0, 120);
            if ($name === '' && $role === '') continue;

            $rank = mb_substr(trim((string)($m['rank'] ?? '')), 0, 40);
            $group = mb_substr(trim((string)($m['group'] ?? '')), 0, 60);
            $photoUrl = mb_substr(trim((string)($m['photoUrl'] ?? '')), 0, 300);

            $members[] = [
                'rank' => $rank,
                'name' => $name,
                'role' => $role,
                'group' => $group,
                'photoUrl' => $photoUrl
            ];
        }

        if ($title === '' && empty($members)) continue;
        $clean[] = [
            'title' => $title,
            'accent' => $accent,
            'members' => $members
        ];
    }
    return $clean;
}

/**
 * Normalizes the JSON content payload for an Org Chart slide.
 *
 * @param array $data Raw slide payload.
 * @return array Normalized org chart slide content fields.
 */
function buildOrgChartSlideContent(array $data): array {
    $orgChartId = isset($data['orgChartId']) && is_numeric($data['orgChartId']) ? (int)$data['orgChartId'] : 0;
    $title = trim((string)($data['title'] ?? ''));
    return [
        'title' => $title,
        'orgChartId' => $orgChartId
    ];
}

const FLIGHT_POSITIONS = ['top', 'left', 'right', 'bottom'];
const FLIGHT_ACCENTS = ['gold', 'deep-blue', 'light-blue', 'red'];

/**
 * Validates and sanitizes a flight payload for insert/update.
 *
 * @param array $data Raw request payload.
 * @return array{ok: bool, error?: string, payload?: array}
 */
function sanitizeFlightPayload(array $data): array {
    $name = mb_substr(trim((string)($data['name'] ?? '')), 0, 80);
    if ($name === '') {
        return ['ok' => false, 'error' => 'Flight name is required'];
    }

    $rawPos = strtolower(trim((string)($data['position'] ?? 'left')));
    $position = in_array($rawPos, FLIGHT_POSITIONS, true) ? $rawPos : 'left';

    $rawAccent = strtolower(trim((string)($data['accent_color'] ?? 'deep-blue')));
    $accent = in_array($rawAccent, FLIGHT_ACCENTS, true) ? $rawAccent : 'deep-blue';

    $sortOrder = isset($data['sort_order']) && is_numeric($data['sort_order'])
        ? (int)$data['sort_order']
        : 0;

    return [
        'ok' => true,
        'payload' => [
            'name' => $name,
            'position' => $position,
            'accent_color' => $accent,
            'sort_order' => $sortOrder
        ]
    ];
}

/**
 * Validates and sanitizes a flight member (NCO or Cadet) with PERSEC-safe Initial. Surname formatting.
 *
 * @param array $data Raw member payload.
 * @return array{ok: bool, error?: string, payload?: array}
 */
function sanitizeFlightMemberPayload(array $data): array {
    $flightId = isset($data['flight_id']) && is_numeric($data['flight_id']) ? (int)$data['flight_id'] : 0;
    if ($flightId <= 0) {
        return ['ok' => false, 'error' => 'Valid flight_id is required'];
    }

    $rawType = strtolower(trim((string)($data['member_type'] ?? 'cadet')));
    $memberType = $rawType === 'nco' ? 'nco' : 'cadet';

    $rawRank = trim((string)($data['rank'] ?? 'Cdt'));
    $rank = function_exists('normalizeCadetRank') ? normalizeCadetRank($rawRank) : ($rawRank !== '' ? $rawRank : 'Cdt');

    $rawName = trim((string)($data['display_name'] ?? ''));
    if ($rawName === '') {
        return ['ok' => false, 'error' => 'Member name is required'];
    }

    $displayName = function_exists('normalizeInitialSurname')
        ? (normalizeInitialSurname($rawName) ?? $rawName)
        : $rawName;
    $displayName = mb_substr($displayName, 0, 80);

    $roleLabel = mb_substr(trim((string)($data['role_label'] ?? '')), 0, 80);
    $sortOrder = isset($data['sort_order']) && is_numeric($data['sort_order'])
        ? (int)$data['sort_order']
        : 0;

    return [
        'ok' => true,
        'payload' => [
            'flight_id' => $flightId,
            'member_type' => $memberType,
            'rank' => $rank,
            'display_name' => $displayName,
            'role_label' => $roleLabel,
            'sort_order' => $sortOrder
        ]
    ];
}

/**
 * Normalizes the JSON content payload for a Flights slide.
 *
 * @param array $data Raw slide payload.
 * @return array Normalized flights slide content fields.
 */
function buildFlightsSlideContent(array $data): array {
    $title = trim((string)($data['title'] ?? ''));
    $layout = ($data['layout'] ?? 'board') === 'per_flight' ? 'per_flight' : 'board';
    return [
        'title' => $title !== '' ? $title : 'Squadron Flights',
        'layout' => $layout,
        'showCounts' => array_key_exists('showCounts', $data) ? (bool)$data['showCounts'] : true
    ];
}
