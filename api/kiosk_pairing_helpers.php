<?php
// api/kiosk_pairing_helpers.php

const KIOSK_PAIRING_TTL_SECONDS = 300;
const KIOSK_PAIRING_MAX_PENDING = 50;

/**
 * Checks whether a kiosk pairing action is valid ('enable' or 'disable').
 *
 * @param string $action Requested kiosk mode action.
 * @return bool True if valid, false otherwise.
 */
function isValidKioskPairingAction(string $action): bool {
    return in_array($action, ['enable', 'disable'], true);
}

/**
 * Validates the hexadecimal format of a raw kiosk pairing token.
 *
 * @param string $token Raw token string from request or query string.
 * @return bool True if syntactically valid, false otherwise.
 */
function isValidKioskPairingTokenFormat(string $token): bool {
    return preg_match('/^[a-f0-9]{32,128}$/', $token) === 1;
}

/**
 * Computes the SHA-256 hash stored for a raw pairing token.
 *
 * @param string $token Raw pairing token.
 * @return string Lowercase hex SHA-256 digest.
 */
function hashKioskPairingToken(string $token): string {
    return hash('sha256', $token);
}

/**
 * Removes expired, consumed, and cancelled kiosk pairing tokens from SQLite.
 *
 * @param PDO      $pdo Database connection.
 * @param int|null $now Optional Unix timestamp override for deterministic tests.
 * @return void
 */
function cleanupExpiredKioskPairingTokens(PDO $pdo, ?int $now = null): void {
    $now = $now ?? time();
    $stmt = $pdo->prepare("DELETE FROM kiosk_pairing_tokens WHERE expires_at <= ? OR status IN ('consumed', 'cancelled')");
    $stmt->execute([$now]);
}

/**
 * Generates and stores a short-lived one-time kiosk pairing token.
 *
 * @param PDO      $pdo        Database connection.
 * @param string   $action     Either 'enable' or 'disable'.
 * @param int|null $now        Optional Unix timestamp override.
 * @param int      $ttlSeconds Lifetime of the token in seconds.
 * @return array{token: string, action: string, expires_at: int, expires_in: int}
 * @throws InvalidArgumentException If $action is invalid.
 */
function createKioskPairingToken(PDO $pdo, string $action, ?int $now = null, int $ttlSeconds = KIOSK_PAIRING_TTL_SECONDS): array {
    if (!isValidKioskPairingAction($action)) {
        throw new InvalidArgumentException('Invalid kiosk pairing action.');
    }

    $now = $now ?? time();
    cleanupExpiredKioskPairingTokens($pdo, $now);

    $pendingCount = (int)$pdo->query("SELECT COUNT(*) FROM kiosk_pairing_tokens WHERE status = 'pending'")->fetchColumn();
    if ($pendingCount >= KIOSK_PAIRING_MAX_PENDING) {
        $toRemove = ($pendingCount - KIOSK_PAIRING_MAX_PENDING) + 1;
        $trimStmt = $pdo->prepare("
            DELETE FROM kiosk_pairing_tokens
            WHERE id IN (
                SELECT id FROM kiosk_pairing_tokens
                WHERE status = 'pending'
                ORDER BY created_at ASC, id ASC
                LIMIT ?
            )
        ");
        $trimStmt->bindValue(1, $toRemove, PDO::PARAM_INT);
        $trimStmt->execute();
    }

    $token = bin2hex(random_bytes(24));
    $hash = hashKioskPairingToken($token);
    $expiresAt = $now + $ttlSeconds;

    $stmt = $pdo->prepare("
        INSERT INTO kiosk_pairing_tokens (token_hash, action, status, approved_by, created_at, expires_at)
        VALUES (?, ?, 'pending', NULL, ?, ?)
    ");
    $stmt->execute([$hash, $action, $now, $expiresAt]);

    return [
        'token' => $token,
        'action' => $action,
        'expires_at' => $expiresAt,
        'expires_in' => $ttlSeconds,
    ];
}

/**
 * Inspects a kiosk pairing token without consuming it (used by the phone approval page).
 *
 * @param PDO      $pdo   Database connection.
 * @param string   $token Raw pairing token.
 * @param int|null $now   Optional Unix timestamp override.
 * @return array{status: string, action?: string, expires_at?: int}
 */
function inspectKioskPairingToken(PDO $pdo, string $token, ?int $now = null): array {
    if (!isValidKioskPairingTokenFormat($token)) {
        return ['status' => 'invalid'];
    }

    $hash = hashKioskPairingToken($token);
    $stmt = $pdo->prepare("SELECT action, status, expires_at FROM kiosk_pairing_tokens WHERE token_hash = ?");
    $stmt->execute([$hash]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$row) {
        return ['status' => 'invalid'];
    }

    $now = $now ?? time();
    $expiresAt = (int)$row['expires_at'];
    if ($expiresAt <= $now && $row['status'] !== 'consumed') {
        return [
            'status' => 'expired',
            'action' => $row['action'],
            'expires_at' => $expiresAt,
        ];
    }

    return [
        'status' => $row['status'],
        'action' => $row['action'],
        'expires_at' => $expiresAt,
    ];
}

/**
 * Polls a kiosk pairing token from the display board browser.
 * Atomically transitions an approved token to 'consumed' on first read so approvals are single-use.
 *
 * @param PDO      $pdo   Database connection.
 * @param string   $token Raw pairing token.
 * @param int|null $now   Optional Unix timestamp override.
 * @return array{status: string, action?: string, expires_at?: int}
 */
function pollKioskPairingToken(PDO $pdo, string $token, ?int $now = null): array {
    if (!isValidKioskPairingTokenFormat($token)) {
        return ['status' => 'invalid'];
    }

    $hash = hashKioskPairingToken($token);
    $stmt = $pdo->prepare("SELECT id, action, status, expires_at FROM kiosk_pairing_tokens WHERE token_hash = ?");
    $stmt->execute([$hash]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$row) {
        return ['status' => 'invalid'];
    }

    $now = $now ?? time();
    $expiresAt = (int)$row['expires_at'];
    if ($expiresAt <= $now && $row['status'] !== 'consumed') {
        return [
            'status' => 'expired',
            'action' => $row['action'],
            'expires_at' => $expiresAt,
        ];
    }

    if ($row['status'] === 'approved') {
        $consume = $pdo->prepare("UPDATE kiosk_pairing_tokens SET status = 'consumed' WHERE id = ? AND status = 'approved'");
        $consume->execute([(int)$row['id']]);
        if ($consume->rowCount() === 1) {
            return [
                'status' => 'approved',
                'action' => $row['action'],
                'expires_at' => $expiresAt,
            ];
        }
        return [
            'status' => 'consumed',
            'action' => $row['action'],
            'expires_at' => $expiresAt,
        ];
    }

    return [
        'status' => $row['status'],
        'action' => $row['action'],
        'expires_at' => $expiresAt,
    ];
}

/**
 * Approves a pending, non-expired kiosk pairing token on behalf of an authorized user.
 *
 * @param PDO      $pdo    Database connection.
 * @param string   $token  Raw pairing token.
 * @param int      $userId Authenticated approving user ID.
 * @param int|null $now    Optional Unix timestamp override.
 * @return array{ok: bool, action?: string, reason?: string}
 */
function approveKioskPairingToken(PDO $pdo, string $token, int $userId, ?int $now = null): array {
    if (!isValidKioskPairingTokenFormat($token)) {
        return ['ok' => false, 'reason' => 'invalid'];
    }

    $hash = hashKioskPairingToken($token);
    $stmt = $pdo->prepare("SELECT id, action, status, expires_at FROM kiosk_pairing_tokens WHERE token_hash = ?");
    $stmt->execute([$hash]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$row) {
        return ['ok' => false, 'reason' => 'invalid'];
    }

    $now = $now ?? time();
    if ((int)$row['expires_at'] <= $now) {
        return ['ok' => false, 'reason' => 'expired'];
    }

    if ($row['status'] !== 'pending') {
        return ['ok' => false, 'reason' => 'already_used'];
    }

    $update = $pdo->prepare("
        UPDATE kiosk_pairing_tokens
        SET status = 'approved', approved_by = ?
        WHERE token_hash = ? AND status = 'pending' AND expires_at > ?
    ");
    $update->execute([$userId, $hash, $now]);

    if ($update->rowCount() === 1) {
        return ['ok' => true, 'action' => $row['action']];
    }

    return ['ok' => false, 'reason' => 'already_used'];
}

/**
 * Cancels a pending kiosk pairing token.
 *
 * @param PDO    $pdo   Database connection.
 * @param string $token Raw pairing token.
 * @return bool True if a pending token was cancelled, false otherwise.
 */
function cancelKioskPairingToken(PDO $pdo, string $token): bool {
    if (!isValidKioskPairingTokenFormat($token)) {
        return false;
    }

    $hash = hashKioskPairingToken($token);
    $stmt = $pdo->prepare("UPDATE kiosk_pairing_tokens SET status = 'cancelled' WHERE token_hash = ? AND status = 'pending'");
    $stmt->execute([$hash]);
    return $stmt->rowCount() === 1;
}
