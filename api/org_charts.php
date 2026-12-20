<?php
// api/org_charts.php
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
        $stmt = $pdo->query("SELECT id, name, subtitle, tiers_json, created_at, updated_at FROM org_charts ORDER BY name ASC, id ASC");
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$row) {
            $row['id'] = (int)$row['id'];
            $decoded = json_decode((string)$row['tiers_json'], true);
            $row['tiers'] = is_array($decoded) ? $decoded : [];
            unset($row['tiers_json']);
        }
        jsonResponse(['charts' => $rows]);
    } elseif ($action === 'export') {
        requirePermission($pdo, 'edit_squadron_info');
        $chartId = isset($_GET['id']) && is_numeric($_GET['id']) ? (int)$_GET['id'] : null;
        $res = exportOrgChartsData($pdo, $chartId);
        if (!$res['ok']) {
            jsonError($res['error'], 404);
        }
        jsonResponse($res['envelope']);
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
        $name = trim((string)($data['name'] ?? ''));
        if ($name === '') {
            jsonError('Org chart name is required', 400);
        }
        $name = mb_substr($name, 0, 120);
        $subtitle = mb_substr(trim((string)($data['subtitle'] ?? '')), 0, 160);

        $rawTiers = $data['tiers'] ?? [];
        if (is_string($rawTiers)) {
            $rawTiers = json_decode($rawTiers, true) ?? [];
        }
        $tiers = sanitizeOrgChartTiers(is_array($rawTiers) ? $rawTiers : []);
        $tiersJson = (string)json_encode($tiers);

        $id = isset($data['id']) && is_numeric($data['id']) ? (int)$data['id'] : 0;
        if ($id > 0) {
            $stmt = $pdo->prepare(
                "UPDATE org_charts SET name = ?, subtitle = ?, tiers_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
            );
            $stmt->execute([$name, $subtitle, $tiersJson, $id]);
        } else {
            $stmt = $pdo->prepare("INSERT INTO org_charts (name, subtitle, tiers_json) VALUES (?, ?, ?)");
            $stmt->execute([$name, $subtitle, $tiersJson]);
            $id = (int)$pdo->lastInsertId();
        }
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['id' => $id]);
    } elseif ($action === 'delete') {
        $id = isset($data['id']) && is_numeric($data['id']) ? (int)$data['id'] : 0;
        if ($id <= 0) {
            jsonError('Valid org chart id required', 400);
        }
        $stmt = $pdo->prepare("DELETE FROM org_charts WHERE id = ?");
        $stmt->execute([$id]);
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['success' => true]);
    } elseif ($action === 'upload_portrait') {
        $url = handleImageUpload($pdo, 'portrait_file', 'Org Chart Portrait', 'Org chart member portrait', '["org-portrait"]');
        if (!$url) {
            jsonError('Valid image file required', 400);
        }
        jsonResponse(['url' => $url]);
    } elseif ($action === 'import') {
        $mode = (string)($data['mode'] ?? 'merge');
        $payload = is_array($data['payload'] ?? null) ? $data['payload'] : $data;
        try {
            $res = importOrgChartsData($pdo, $payload, $mode);
            if (!$res['ok']) {
                jsonError($res['error'], 400);
            }
            jsonResponse($res['stats']);
        } catch (Throwable $e) {
            error_log('Org charts import failed: ' . $e->getMessage());
            jsonError(IS_DEBUG ? $e->getMessage() : 'Database error during org chart import', 500);
        }
    }
    jsonError('Invalid action', 400);
}

jsonError('Method not allowed', 405);
