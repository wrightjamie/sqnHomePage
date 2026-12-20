<?php
require_once 'config.php';
require_once 'utils.php';

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];

$data = getRequestData($method);

if ($method === 'GET' && $action === 'config') {
    requirePermission($pdo, 'view_home');
    $stmt = $pdo->prepare("SELECT value FROM settings WHERE key = 'home_config'");
    $stmt->execute();
    $result = $stmt->fetchColumn();
    if ($result) {
        $decoded = json_decode($result, true);
        jsonResponse($decoded);
    } else {
        jsonError('No config found', 404);
    }
    exit;
}

// POST actions require edit_home permission and CSRF token
requirePermission($pdo, 'edit_home');
if ($method !== 'GET' && $method !== 'HEAD') {
    requireCsrfToken();
}

if ($method === 'POST' && $action === 'config') {
    $jsonConfig = json_encode($data);
    $stmt = $pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES ('home_config', ?)");
    $stmt->execute([$jsonConfig]);
    jsonResponse(['message' => 'Config saved']);
}

jsonError('Invalid action', 400);
