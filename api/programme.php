<?php
require_once 'config.php';
require_once 'utils.php';
require_once 'programme_helpers.php';
require_once 'data_transfer_helpers.php';

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'POST') {
    if (!empty($_POST)) {
        $data = $_POST;
    } else {
        $data = json_decode(file_get_contents('php://input'), true) ?? [];
    }
} else {
    $data = $_GET;
}

if ($method === 'GET' && session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}

if ($method === 'GET' && $action === 'config') {
    if (!hasPermission($pdo, 'view_programme') && !hasPermission($pdo, 'view_displayboard')) {
        jsonError('Forbidden: You do not have permission to perform this action.', 403);
    }
    $stmt = $pdo->prepare("SELECT value FROM settings WHERE key = 'programme_config'");
    $stmt->execute();
    $result = $stmt->fetchColumn();
    if ($result) {
        $decoded = json_decode($result, true);
        jsonResponse($decoded);
    } else {
        // Fallback default structure
        $defaultProgrammeConfig = [
            "uniforms" => [],
            "parade_nights" => [],
            "activity_types" => [],
            "classifications" => [],
            "ranks" => [],
            "staff" => []
        ];
        jsonResponse($defaultProgrammeConfig);
    }
}

if ($method === 'GET' && $action === 'month') {
    requirePermission($pdo, 'view_programme');
    $year = $_GET['year'] ?? '';
    $month = $_GET['month'] ?? '';
    $key = "programme_{$year}_{$month}";
    
    $stmt = $pdo->prepare("SELECT value FROM settings WHERE key = ?");
    $stmt->execute([$key]);
    $result = $stmt->fetchColumn();
    if ($result) {
        $decoded = json_decode($result, true);
        jsonResponse($decoded);
    } else {
        jsonResponse(['parade_nights' => [], 'month_comments' => []]);
    }
}

if ($method === 'GET' && $action === 'night') {
    if (!hasPermission($pdo, 'view_programme') && !hasPermission($pdo, 'view_displayboard')) {
        jsonError('Forbidden: You do not have permission to perform this action.', 403);
    }
    $mode = (string)($_GET['mode'] ?? 'next');
    $specificDate = isset($_GET['date']) ? (string)$_GET['date'] : null;

    jsonResponse(resolveProgrammeSlideNight($pdo, $mode, $specificDate));
}

if ($method === 'GET' && $action === 'autocomplete') {
    requirePermission($pdo, 'view_programme');
    $stmt = $pdo->prepare("SELECT value FROM settings WHERE key = 'programme_autocomplete_cache'");
    $stmt->execute();
    $result = $stmt->fetchColumn();
    if ($result) {
        $decoded = json_decode($result, true);
        jsonResponse($decoded);
    } else {
        jsonResponse(['activities' => [], 'comments' => []]);
    }
}

if ($method === 'GET' && $action === 'export') {
    requirePermission($pdo, 'edit_programme');
    jsonResponse(exportProgrammeData($pdo));
}

if ($method === 'GET' && $action === 'rename_preview') {
    requirePermission($pdo, 'edit_programme');
    $type = trim((string)($_GET['type'] ?? ''));
    $oldValue = trim((string)($_GET['old_value'] ?? ''));

    if (!isValidProgrammeRenameType($type) || $oldValue === '') {
        jsonError('Valid type and old_value required.', 400);
    }

    $preview = propagateProgrammeRename($pdo, $type, $oldValue, $oldValue, false);
    jsonResponse($preview);
}

// POST actions require authentication
if ($method === 'POST') {
    $hasEditProg = hasPermission($pdo, 'edit_programme');
    $hasEditDuties = hasPermission($pdo, 'edit_duties');
    if (!$hasEditProg && !$hasEditDuties) {
        jsonError("Permission denied.", 403);
    }
}

if ($method === 'POST' && $action === 'import') {
    if (!hasPermission($pdo, 'edit_programme')) jsonError("Permission denied.", 403);
    $mode = (string)($data['mode'] ?? 'merge');
    $payload = is_array($data['payload'] ?? null) ? $data['payload'] : $data;
    $sections = is_array($data['sections'] ?? null) ? $data['sections'] : [];
    try {
        $res = importProgrammeData($pdo, $payload, $mode, $sections);
        if (!$res['ok']) {
            jsonError($res['error'], 400);
        }
        jsonResponse($res['stats']);
    } catch (Throwable $e) {
        error_log('Programme import failed: ' . $e->getMessage());
        jsonError(IS_DEBUG ? $e->getMessage() : 'Database error during programme import', 500);
    }
}

if ($method === 'POST' && $action === 'config') {
    if (!hasPermission($pdo, 'edit_programme')) jsonError("Permission denied.", 403);
    $jsonConfig = json_encode($data);
    $stmt = $pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES ('programme_config', ?)");
    $stmt->execute([$jsonConfig]);
    touchDisplayboardLastUpdated($pdo);
    jsonResponse(['success' => true, 'message' => 'Config saved']);
}

if ($method === 'POST' && $action === 'rename_references') {
    if (!hasPermission($pdo, 'edit_programme')) jsonError("Permission denied.", 403);
    $type = trim((string)($data['type'] ?? ''));
    $oldValue = trim((string)($data['old_value'] ?? ''));
    $newValue = trim((string)($data['new_value'] ?? ''));

    if (!isValidProgrammeRenameType($type) || $oldValue === '' || $newValue === '') {
        jsonError('Valid type, old_value, and new_value required.', 400);
    }

    try {
        $result = propagateProgrammeRename($pdo, $type, $oldValue, $newValue, true);
        if ($result['updated_months'] > 0) {
            touchDisplayboardLastUpdated($pdo);
        }
        jsonResponse([
            'success' => true,
            'updated_nights' => $result['matching_nights'],
            'updated_occurrences' => $result['matching_occurrences'],
            'updated_months' => $result['updated_months'],
            'from_date' => $result['from_date']
        ]);
    } catch (Exception $e) {
        jsonError('Failed to update upcoming parade nights.', 500);
    }
}

if ($method === 'POST' && $action === 'month') {
    $year = filter_var($data['year'] ?? null, FILTER_VALIDATE_INT);
    $month = filter_var($data['month'] ?? null, FILTER_VALIDATE_INT);
    $programme = $data['programme'] ?? [];
    
    if ($year === false || $month === false || $year < 1970 || $year > 2100 || $month < 1 || $month > 12) {
        jsonError('Valid year and month required', 400);
    }
    
    $key = "programme_{$year}_{$month}";

    if (!hasPermission($pdo, 'edit_programme') && hasPermission($pdo, 'edit_duties')) {
        // Restricted duties-only edit mode: allow creating/updating a month skeleton with duties only
        $stmt = $pdo->prepare("SELECT value FROM settings WHERE key = ?");
        $stmt->execute([$key]);
        $existingResult = $stmt->fetchColumn();
        $existingData = $existingResult ? json_decode($existingResult, true) : null;

        $configStmt = $pdo->prepare("SELECT value FROM settings WHERE key = 'programme_config'");
        $configStmt->execute();
        $configResult = $configStmt->fetchColumn();
        $programmeConfig = $configResult ? (json_decode($configResult, true) ?: []) : [];

        $programme = mergeDutiesOnlyProgramme(
            $programmeConfig,
            is_array($existingData) ? $existingData : null,
            is_array($programme) ? $programme : [],
            (int)$year,
            (int)$month
        );
    }
    
    $jsonProgramme = json_encode($programme);
    
    $stmt = $pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)");
    $stmt->execute([$key, $jsonProgramme]);
    
    if (hasPermission($pdo, 'edit_programme')) {
        // Update autocomplete cache
        $stmt = $pdo->prepare("SELECT value FROM settings WHERE key = 'programme_autocomplete_cache'");
        $stmt->execute();
        $result = $stmt->fetchColumn();
    $cache = $result ? json_decode($result, true) : ['activities' => [], 'comments' => []];
    
    // Tally frequencies
    $activityFreq = [];
    $commentFreq = [];
    
    // Repopulate from scratch based on existing cache to maintain past counts, but decay them over time?
    // Let's just maintain a simple dict of {name: count} and increment.
    foreach($cache['activities'] as $act) {
        $activityFreq[$act['name']] = $act['count'];
    }
    foreach($cache['comments'] as $com) {
        $commentFreq[$com['name']] = $com['count'];
    }
    
    // Process new programme
    if (isset($programme['parade_nights']) && is_array($programme['parade_nights'])) {
        foreach($programme['parade_nights'] as $pn) {
            if (isset($pn['activities']) && is_array($pn['activities'])) {
                foreach($pn['activities'] as $act) {
                    if (!empty($act['name'])) {
                        $n = trim($act['name']);
                        if (!isset($activityFreq[$n])) $activityFreq[$n] = 0;
                        $activityFreq[$n]++;
                    }
                }
            }
            if (isset($pn['notes']) && is_array($pn['notes'])) {
                foreach($pn['notes'] as $note) {
                    if (!empty($note)) {
                        $n = trim($note);
                        if (!isset($commentFreq[$n])) $commentFreq[$n] = 0;
                        $commentFreq[$n]++;
                    }
                }
            }
        }
    }
    if (isset($programme['month_comments']) && is_array($programme['month_comments'])) {
        foreach($programme['month_comments'] as $note) {
            if (!empty($note)) {
                $n = trim($note);
                if (!isset($commentFreq[$n])) $commentFreq[$n] = 0;
                $commentFreq[$n]++;
            }
        }
    }
    
    // Convert back to sorted arrays
    $newActivities = [];
    foreach($activityFreq as $name => $count) {
        $newActivities[] = ['name' => $name, 'count' => $count];
    }
    usort($newActivities, function($a, $b) { return $b['count'] <=> $a['count']; });
    
    $newComments = [];
    foreach($commentFreq as $name => $count) {
        $newComments[] = ['name' => $name, 'count' => $count];
    }
    usort($newComments, function($a, $b) { return $b['count'] <=> $a['count']; });
    
    $newCache = [
        'activities' => array_slice($newActivities, 0, 100), // Keep top 100
        'comments' => array_slice($newComments, 0, 100)
    ];
    
    $stmt = $pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES ('programme_autocomplete_cache', ?)");
    $stmt->execute([json_encode($newCache)]);
    } // End of if (hasPermission($pdo, 'edit_programme'))
    
    touchDisplayboardLastUpdated($pdo);
    jsonResponse(['success' => true, 'message' => 'Month saved']);
}

jsonError('Invalid action', 400);
