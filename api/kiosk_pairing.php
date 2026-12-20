<?php
// api/kiosk_pairing.php
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/utils.php';
require_once __DIR__ . '/kiosk_pairing_helpers.php';

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($action === 'create') {
    requireMethod(['POST']);
    requireCsrfToken();
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'cli';
    if (!checkRateLimit("kiosk_create:{$ip}", 20, 300)) {
        jsonError('Too many pairing requests. Please wait a few minutes.', 429);
    }
    $data = getRequestData('POST');
    $mode = trim((string)($data['mode'] ?? ''));
    if (!isValidKioskPairingAction($mode)) {
        jsonError('Invalid kiosk mode action.', 400);
    }

    $created = createKioskPairingToken($pdo, $mode);
    jsonResponse($created);
}

if ($action === 'status') {
    requireMethod(['GET']);
    $token = trim((string)($_GET['token'] ?? ''));
    jsonResponse(pollKioskPairingToken($pdo, $token));
}

if ($action === 'inspect') {
    requireMethod(['GET']);
    $token = trim((string)($_GET['token'] ?? ''));
    jsonResponse(inspectKioskPairingToken($pdo, $token));
}

if ($action === 'approve') {
    requireMethod(['POST']);
    requireCsrfToken();
    if (!isset($_SESSION['user_id'])) {
        jsonError('Unauthorized: Please sign in first.', 401);
    }
    requirePermission($pdo, 'set_kiosk');

    $data = getRequestData('POST');
    $token = trim((string)($data['token'] ?? ''));
    $result = approveKioskPairingToken($pdo, $token, (int)$_SESSION['user_id']);

    if ($result['ok']) {
        jsonResponse([
            'approved' => true,
            'action' => $result['action'],
        ]);
    }

    $reason = $result['reason'] ?? 'invalid';
    if ($reason === 'expired') {
        jsonError('This QR pairing request has expired. Generate a new QR code on the display board.', 410);
    }
    if ($reason === 'already_used') {
        jsonError('This QR pairing request has already been used or cancelled.', 409);
    }
    jsonError('Invalid or unknown kiosk pairing token.', 404);
}

if ($action === 'cancel') {
    requireMethod(['POST']);
    requireCsrfToken();
    $data = getRequestData('POST');
    $token = trim((string)($data['token'] ?? ''));
    cancelKioskPairingToken($pdo, $token);
    jsonResponse(['cancelled' => true]);
}

jsonError('Invalid action', 400);
