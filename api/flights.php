<?php
// api/flights.php
require_once 'config.php';
require_once 'utils.php';
require_once 'awards_helpers.php';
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

        $stmtFlights = $pdo->query(
            "SELECT id, name, position, accent_color, sort_order, created_at, updated_at
             FROM flights
             ORDER BY CASE position
                WHEN 'top' THEN 1
                WHEN 'left' THEN 2
                WHEN 'right' THEN 3
                ELSE 4
             END, sort_order ASC, id ASC"
        );
        $flights = $stmtFlights->fetchAll(PDO::FETCH_ASSOC);

        $stmtMembers = $pdo->query(
            "SELECT id, flight_id, member_type, rank, display_name, role_label, sort_order
             FROM flight_members
             ORDER BY sort_order ASC, display_name ASC, id ASC"
        );
        $allMembers = $stmtMembers->fetchAll(PDO::FETCH_ASSOC);

        $grouped = [];
        foreach ($allMembers as $m) {
            $fid = (int)$m['flight_id'];
            if (!isset($grouped[$fid])) {
                $grouped[$fid] = ['ncos' => [], 'cadets' => []];
            }
            $m['id'] = (int)$m['id'];
            $m['flight_id'] = $fid;
            $m['sort_order'] = (int)$m['sort_order'];
            if ($m['member_type'] === 'nco') {
                $grouped[$fid]['ncos'][] = $m;
            } else {
                $grouped[$fid]['cadets'][] = $m;
            }
        }

        foreach ($flights as &$f) {
            $fid = (int)$f['id'];
            $f['id'] = $fid;
            $f['sort_order'] = (int)$f['sort_order'];
            $f['ncos'] = $grouped[$fid]['ncos'] ?? [];
            $f['cadets'] = $grouped[$fid]['cadets'] ?? [];
        }

        jsonResponse(['flights' => $flights]);
    } elseif ($action === 'export') {
        requirePermission($pdo, 'edit_flights');
        jsonResponse(exportFlightsData($pdo));
    }
    jsonError('Invalid action', 400);
}

requirePermission($pdo, 'edit_flights');

if ($method === 'POST') {
    if (!empty($_POST)) {
        $data = $_POST;
    } else {
        $data = json_decode(file_get_contents('php://input'), true) ?? [];
    }

    if ($action === 'save_flight') {
        $validation = sanitizeFlightPayload($data);
        if (!$validation['ok']) {
            jsonError($validation['error'], 400);
        }
        $payload = $validation['payload'];
        $id = isset($data['id']) && is_numeric($data['id']) ? (int)$data['id'] : 0;

        if ($id > 0) {
            $stmt = $pdo->prepare(
                "UPDATE flights SET name = ?, position = ?, accent_color = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
            );
            $stmt->execute([$payload['name'], $payload['position'], $payload['accent_color'], $payload['sort_order'], $id]);
        } else {
            $stmt = $pdo->prepare("INSERT INTO flights (name, position, accent_color, sort_order) VALUES (?, ?, ?, ?)");
            $stmt->execute([$payload['name'], $payload['position'], $payload['accent_color'], $payload['sort_order']]);
            $id = (int)$pdo->lastInsertId();
        }
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['id' => $id]);
    } elseif ($action === 'delete_flight') {
        $id = isset($data['id']) && is_numeric($data['id']) ? (int)$data['id'] : 0;
        if ($id <= 0) {
            jsonError('Valid flight id required', 400);
        }
        $pdo->exec('PRAGMA foreign_keys = ON');
        $stmt = $pdo->prepare("DELETE FROM flights WHERE id = ?");
        $stmt->execute([$id]);
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['success' => true]);
    } elseif ($action === 'save_member') {
        $validation = sanitizeFlightMemberPayload($data);
        if (!$validation['ok']) {
            jsonError($validation['error'], 400);
        }
        $payload = $validation['payload'];
        $id = isset($data['id']) && is_numeric($data['id']) ? (int)$data['id'] : 0;

        if ($id > 0) {
            $stmt = $pdo->prepare(
                "UPDATE flight_members
                 SET flight_id = ?, member_type = ?, rank = ?, display_name = ?, role_label = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?"
            );
            $stmt->execute([
                $payload['flight_id'],
                $payload['member_type'],
                $payload['rank'],
                $payload['display_name'],
                $payload['role_label'],
                $payload['sort_order'],
                $id
            ]);
        } else {
            $stmt = $pdo->prepare(
                "INSERT INTO flight_members (flight_id, member_type, rank, display_name, role_label, sort_order)
                 VALUES (?, ?, ?, ?, ?, ?)"
            );
            $stmt->execute([
                $payload['flight_id'],
                $payload['member_type'],
                $payload['rank'],
                $payload['display_name'],
                $payload['role_label'],
                $payload['sort_order']
            ]);
            $id = (int)$pdo->lastInsertId();
        }
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['id' => $id]);
    } elseif ($action === 'move_member') {
        $id = isset($data['id']) && is_numeric($data['id']) ? (int)$data['id'] : 0;
        $targetFlightId = isset($data['flight_id']) && is_numeric($data['flight_id']) ? (int)$data['flight_id'] : 0;
        if ($id <= 0 || $targetFlightId <= 0) {
            jsonError('Valid member id and target flight_id required', 400);
        }
        $stmt = $pdo->prepare("UPDATE flight_members SET flight_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
        $stmt->execute([$targetFlightId, $id]);
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['success' => true]);
    } elseif ($action === 'bulk_add_members') {
        $flightId = isset($data['flight_id']) && is_numeric($data['flight_id']) ? (int)$data['flight_id'] : 0;
        $rawText = (string)($data['names_text'] ?? '');
        if ($flightId <= 0 || trim($rawText) === '') {
            jsonError('Valid flight_id and names_text required', 400);
        }
        $lines = preg_split('/\r\n|\r|\n/', $rawText) ?: [];
        $added = 0;
        $pdo->beginTransaction();
        try {
            $stmtCheck = $pdo->prepare("SELECT COUNT(*) FROM flight_members WHERE flight_id = ? AND LOWER(display_name) = LOWER(?)");
            $stmtInsert = $pdo->prepare(
                "INSERT INTO flight_members (flight_id, member_type, rank, display_name, role_label, sort_order)
                 VALUES (?, 'cadet', 'Cdt', ?, '', 0)"
            );
            foreach ($lines as $line) {
                $trimmed = trim($line);
                if ($trimmed === '') continue;
                $norm = normalizeInitialSurname($trimmed) ?? $trimmed;
                $norm = mb_substr($norm, 0, 80);
                $stmtCheck->execute([$flightId, $norm]);
                if ((int)$stmtCheck->fetchColumn() > 0) continue;
                $stmtInsert->execute([$flightId, $norm]);
                $added++;
            }
            touchDisplayboardLastUpdated($pdo);
            $pdo->commit();
            jsonResponse(['added' => $added]);
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            jsonError(IS_DEBUG ? $e->getMessage() : 'Database error', 500);
        }
    } elseif ($action === 'delete_member') {
        $id = isset($data['id']) && is_numeric($data['id']) ? (int)$data['id'] : 0;
        if ($id <= 0) {
            jsonError('Valid member id required', 400);
        }
        $stmt = $pdo->prepare("DELETE FROM flight_members WHERE id = ?");
        $stmt->execute([$id]);
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['success' => true]);
    } elseif ($action === 'import') {
        $mode = (string)($data['mode'] ?? 'merge');
        $payload = is_array($data['payload'] ?? null) ? $data['payload'] : $data;
        try {
            $res = importFlightsData($pdo, $payload, $mode);
            if (!$res['ok']) {
                jsonError($res['error'], 400);
            }
            jsonResponse($res['stats']);
        } catch (Throwable $e) {
            error_log('Flights import failed: ' . $e->getMessage());
            jsonError(IS_DEBUG ? $e->getMessage() : 'Database error during flights import', 500);
        }
    }
    jsonError('Invalid action', 400);
}

jsonError('Method not allowed', 405);
