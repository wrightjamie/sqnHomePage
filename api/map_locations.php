<?php
// api/map_locations.php
require_once 'config.php';
require_once 'utils.php';
require_once 'squadron_helpers.php';
require_once 'data_transfer_helpers.php';

$method = $_SERVER['REQUEST_METHOD'];
$action = $_GET['action'] ?? '';

if ($method === 'GET') {
    if ($action === 'list') {
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        requirePermission($pdo, 'view_displayboard');
        $stmt = $pdo->query(
            "SELECT id, name, short_label, category, latitude, longitude, logo_url, is_home, description, sort_order, created_at, updated_at
             FROM map_locations
             ORDER BY is_home DESC, sort_order ASC, name ASC"
        );
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$row) {
            $row['id'] = (int)$row['id'];
            $row['latitude'] = (float)$row['latitude'];
            $row['longitude'] = (float)$row['longitude'];
            $row['is_home'] = (int)$row['is_home'];
            $row['sort_order'] = (int)$row['sort_order'];
        }
        jsonResponse(['locations' => $rows]);
    } elseif ($action === 'export') {
        requirePermission($pdo, 'edit_squadron_info');
        jsonResponse(exportMapLocationsData($pdo));
    }
    jsonError('Invalid action', 400);
}

requirePermission($pdo, 'edit_squadron_info');

if ($method === 'POST') {
    if (!empty($_POST)) {
        $data = $_POST;
    } else {
        $data = json_decode(file_get_contents('php://input'), true) ?? [];
    }

    if ($action === 'save') {
        $validation = sanitizeMapLocationPayload($data);
        if (!$validation['ok']) {
            jsonError($validation['error'], 400);
        }
        $payload = $validation['payload'];
        $id = isset($data['id']) && is_numeric($data['id']) ? (int)$data['id'] : 0;

        $logoUrl = trim((string)($data['existing_logo_url'] ?? $data['logo_url'] ?? ''));
        $uploadedLogo = handleImageUpload(
            $pdo,
            'logo_file',
            $payload['name'],
            'Area map location badge',
            '["map-badge"]'
        );
        if ($uploadedLogo !== null) {
            $logoUrl = $uploadedLogo;
        }

        try {
            $pdo->beginTransaction();

            if ($payload['is_home'] === 1) {
                if ($id > 0) {
                    $stmtClear = $pdo->prepare("UPDATE map_locations SET is_home = 0 WHERE id != ?");
                    $stmtClear->execute([$id]);
                } else {
                    $pdo->exec("UPDATE map_locations SET is_home = 0");
                }
            }

            if ($id > 0) {
                $stmt = $pdo->prepare(
                    "UPDATE map_locations
                     SET name = ?, short_label = ?, category = ?, latitude = ?, longitude = ?, logo_url = ?, is_home = ?, description = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP
                     WHERE id = ?"
                );
                $stmt->execute([
                    $payload['name'],
                    $payload['short_label'],
                    $payload['category'],
                    $payload['latitude'],
                    $payload['longitude'],
                    $logoUrl,
                    $payload['is_home'],
                    $payload['description'],
                    $payload['sort_order'],
                    $id
                ]);
            } else {
                $stmt = $pdo->prepare(
                    "INSERT INTO map_locations (name, short_label, category, latitude, longitude, logo_url, is_home, description, sort_order)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
                );
                $stmt->execute([
                    $payload['name'],
                    $payload['short_label'],
                    $payload['category'],
                    $payload['latitude'],
                    $payload['longitude'],
                    $logoUrl,
                    $payload['is_home'],
                    $payload['description'],
                    $payload['sort_order']
                ]);
                $id = (int)$pdo->lastInsertId();
            }

            touchDisplayboardLastUpdated($pdo);
            $pdo->commit();
            jsonResponse(['id' => $id, 'logo_url' => $logoUrl]);
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            jsonError(IS_DEBUG ? $e->getMessage() : 'Database error', 500);
        }
    } elseif ($action === 'delete') {
        $id = isset($data['id']) && is_numeric($data['id']) ? (int)$data['id'] : 0;
        if ($id <= 0) {
            jsonError('Valid location id required', 400);
        }
        $stmt = $pdo->prepare("DELETE FROM map_locations WHERE id = ?");
        $stmt->execute([$id]);
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['success' => true]);
    } elseif ($action === 'import') {
        $mode = (string)($data['mode'] ?? 'merge');
        $payload = is_array($data['payload'] ?? null) ? $data['payload'] : $data;
        try {
            $res = importMapLocationsData($pdo, $payload, $mode);
            if (!$res['ok']) {
                jsonError($res['error'], 400);
            }
            jsonResponse($res['stats']);
        } catch (Throwable $e) {
            error_log('Map locations import failed: ' . $e->getMessage());
            jsonError(IS_DEBUG ? $e->getMessage() : 'Database error during map locations import', 500);
        }
    }
    jsonError('Invalid action', 400);
}

jsonError('Method not allowed', 405);
