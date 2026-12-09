<?php
// api/awards.php
require_once 'config.php';
require_once 'utils.php';
require_once 'awards_helpers.php';

$method = $_SERVER['REQUEST_METHOD'];
$action = $_GET['action'] ?? '';

if ($method === 'GET' && $action === 'list') {
    requirePermission($pdo, 'view_displayboard');

    $stmt = $pdo->query("SELECT id, cadet_key, rank, display_name, category, level, awarded_date, source FROM awards ORDER BY awarded_date DESC, id DESC");
    $awards = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $metaStmt = $pdo->prepare("SELECT value FROM settings WHERE key = 'awards_last_imported_at'");
    $metaStmt->execute();
    $rawLastImported = $metaStmt->fetchColumn();
    $lastImported = $rawLastImported ? json_decode($rawLastImported, true) : null;

    jsonResponse([
        'awards' => $awards,
        'last_imported_at' => $lastImported,
    ]);
}

requirePermission($pdo, 'edit_awards');

$data = json_decode(file_get_contents('php://input'), true);
if (!is_array($data)) {
    $data = $_POST;
}

if ($method === 'POST' && $action === 'import') {
    $records = $data['records'] ?? null;
    $mode = (string)($data['mode'] ?? 'sync_categories');

    if (!is_array($records)) {
        jsonError('records array required', 400);
    }

    try {
        $result = importAwardsBatch($pdo, $records, $mode, [
            'format' => $data['format'] ?? 'list',
            'roster_keys' => $data['roster_keys'] ?? [],
            'roster_meta' => $data['roster_meta'] ?? [],
            'matrix_categories' => $data['matrix_categories'] ?? [],
            'assume_date_for_new' => !empty($data['assume_date_for_new']),
        ]);
        touchDisplayboardLastUpdated($pdo);
        jsonResponse($result);
    } catch (Throwable $e) {
        error_log('Awards import failed: ' . $e->getMessage());
        jsonError(IS_DEBUG ? $e->getMessage() : 'Database error during awards import', 500);
    }
}

if ($method === 'POST' && $action === 'create') {
    $clean = validateAwardRecord($data, 'manual');
    if ($clean === null) {
        jsonError('Valid rank, display_name (I. Surname), category, level, and awarded_date (YYYY-MM-DD) required', 400);
    }
    $clean['source'] = 'manual';

    try {
        $stmt = $pdo->prepare("
            INSERT INTO awards (cadet_key, rank, display_name, category, level, awarded_date, source)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(cadet_key, category, level) DO UPDATE SET
                rank = excluded.rank,
                display_name = excluded.display_name,
                awarded_date = excluded.awarded_date,
                source = excluded.source
        ");
        $stmt->execute([
            $clean['cadet_key'],
            $clean['rank'],
            $clean['display_name'],
            $clean['category'],
            $clean['level'],
            $clean['awarded_date'],
            $clean['source'],
        ]);

        $newId = (int)$pdo->lastInsertId();
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['id' => $newId, 'award' => $clean]);
    } catch (PDOException $e) {
        jsonError(IS_DEBUG ? $e->getMessage() : 'Database error', 500);
    }
}

if ($method === 'POST' && $action === 'update') {
    $id = isset($data['id']) ? (int)$data['id'] : 0;
    if ($id <= 0) {
        jsonError('Valid award id required', 400);
    }

    $existingStmt = $pdo->prepare("SELECT * FROM awards WHERE id = ?");
    $existingStmt->execute([$id]);
    $existing = $existingStmt->fetch(PDO::FETCH_ASSOC);
    if (!$existing) {
        jsonError('Award not found', 404);
    }

    $merged = array_merge($existing, $data);
    $clean = validateAwardRecord($merged, (string)$existing['source']);
    if ($clean === null) {
        jsonError('Valid award fields required', 400);
    }

    try {
        $stmt = $pdo->prepare("
            UPDATE awards
            SET rank = ?, display_name = ?, category = ?, level = ?, awarded_date = ?
            WHERE id = ?
        ");
        $stmt->execute([
            $clean['rank'],
            $clean['display_name'],
            $clean['category'],
            $clean['level'],
            $clean['awarded_date'],
            $id,
        ]);
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['updated' => true]);
    } catch (PDOException $e) {
        jsonError(IS_DEBUG ? $e->getMessage() : 'Database error', 500);
    }
}

if ($method === 'POST' && $action === 'clear_dashy') {
    try {
        $stmt = $pdo->exec("DELETE FROM awards WHERE source = 'dashy'");
        $pdo->exec("DELETE FROM settings WHERE key = 'awards_last_imported_at'");
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['deleted' => (int)$stmt]);
    } catch (PDOException $e) {
        jsonError(IS_DEBUG ? $e->getMessage() : 'Database error', 500);
    }
}

if ($method === 'DELETE' && $action === 'delete') {
    $id = isset($_GET['id']) ? (int)$_GET['id'] : (int)($data['id'] ?? 0);
    if ($id <= 0) {
        jsonError('Valid award id required', 400);
    }

    $stmt = $pdo->prepare("DELETE FROM awards WHERE id = ?");
    $stmt->execute([$id]);
    $deleted = $stmt->rowCount();
    if ($deleted > 0) {
        touchDisplayboardLastUpdated($pdo);
    }
    jsonResponse(['deleted' => $deleted]);
}

jsonError('Invalid action or method', 400);
