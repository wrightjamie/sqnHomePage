<?php
// api/example_data.php
require_once 'config.php';
require_once 'utils.php';
require_once 'data_transfer_helpers.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    jsonError('Method not allowed', 405);
}

$type = (string)($_GET['type'] ?? '');
$permMap = [
    'map_locations' => 'edit_squadron_info',
    'org_charts' => 'edit_squadron_info',
    'flights' => 'edit_flights',
    'programme' => 'edit_programme',
];

if (!isset($permMap[$type])) {
    jsonError('Invalid data type', 400);
}

requirePermission($pdo, $permMap[$type]);

$exampleDir = __DIR__ . '/../example_data';
$action = (string)($_GET['action'] ?? 'list');

if ($action === 'list') {
    jsonResponse(['files' => listExampleDataFiles($exampleDir, $type)]);
}

if ($action === 'fetch') {
    $filename = (string)($_GET['file'] ?? '');
    $absPath = resolveExampleDataFile($exampleDir, $filename);
    if ($absPath === null) {
        jsonError('Example file not found', 404);
    }

    $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
    if ($ext === 'zip') {
        if (!in_array($type, ['map_locations', 'org_charts'], true)) {
            jsonError('ZIP bundles are not supported for this data type', 400);
        }
        $inspect = inspectDataTransferZipBundle($absPath, $type);
        if (!$inspect['ok']) {
            jsonError($inspect['error'] ?? 'Example file does not match requested type', 400);
        }
        $contentType = 'application/zip';
    } else {
        $raw = @file_get_contents($absPath);
        $decoded = $raw !== false ? json_decode($raw, true) : null;
        if (!is_array($decoded)) {
            jsonError('Invalid example JSON file', 400);
        }
        $validation = extractImportData($decoded, $type);
        if (!$validation['ok']) {
            jsonError($validation['error'] ?? 'Example file does not match requested type', 400);
        }
        $contentType = 'application/json; charset=utf-8';
    }

    if (ob_get_level() > 0) {
        ob_end_clean();
    }

    header('Content-Type: ' . $contentType);
    header('Content-Length: ' . (string)filesize($absPath));
    header('Cache-Control: no-store, no-cache, must-revalidate');
    readfile($absPath);
    exit;
}

jsonError('Invalid action', 400);
