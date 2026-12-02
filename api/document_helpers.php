<?php
// api/document_helpers.php

/**
 * Resolves the effective document access level ('hidden', 'view', or 'edit')
 * for a given user role context.
 *
 * @param array<string, string> $accessRoles       Map of roleId|'guest' => 'hidden'|'view'|'edit'.
 * @param int|null              $roleId            User's role ID, or null if guest/unassigned.
 * @param string|null           $roleName          User's role name, or null if guest/unassigned.
 * @param bool                  $hasManageSettings Whether the user holds manage_settings permission.
 * @return string One of 'hidden', 'view', or 'edit'.
 */
function resolveDocumentAccess(array $accessRoles, ?int $roleId, ?string $roleName, bool $hasManageSettings): string {
    if ($hasManageSettings) {
        return 'edit';
    }

    if ($roleId === null) {
        $level = $accessRoles['guest'] ?? 'view';
        return $level === 'hidden' ? 'hidden' : 'view';
    }

    $key = (string)$roleId;
    $roleLower = strtolower((string)$roleName);
    $default = ($roleLower === 'admin' || $roleLower === 'staff') ? 'edit' : 'view';
    $level = $accessRoles[$key] ?? $default;

    return in_array($level, ['hidden', 'view', 'edit'], true) ? $level : $default;
}

/**
 * Sanitizes incoming document access_roles input into a validated role => level map.
 *
 * @param mixed $input Array or JSON string of role permissions.
 * @return array<string, string> Sanitized map.
 */
function sanitizeDocumentAccessRoles($input): array {
    if (is_string($input)) {
        $decoded = json_decode($input, true);
        $input = is_array($decoded) ? $decoded : [];
    }
    if (!is_array($input)) {
        return [];
    }

    $clean = [];
    foreach ($input as $key => $val) {
        $keyStr = (string)$key;
        $valStr = is_string($val) ? strtolower(trim($val)) : '';

        if ($keyStr === 'guest') {
            if ($valStr === 'hidden' || $valStr === 'view') {
                $clean['guest'] = $valStr;
            }
            continue;
        }

        if (ctype_digit($keyStr) && (int)$keyStr > 0 && in_array($valStr, ['hidden', 'view', 'edit'], true)) {
            $clean[$keyStr] = $valStr;
        }
    }

    return $clean;
}

/**
 * Resolves the active session user's role and document-management privileges.
 *
 * @param PDO $pdo Active database connection.
 * @return array{role_id: int|null, role_name: string|null, has_manage_settings: bool}
 */
function getCurrentUserDocumentContext(PDO $pdo): array {
    if (!isset($_SESSION['user_id'])) {
        return [
            'role_id' => null,
            'role_name' => null,
            'has_manage_settings' => false,
        ];
    }

    $stmt = $pdo->prepare("
        SELECT u.role_id, u.status, r.name AS role_name
        FROM users u
        LEFT JOIN roles r ON u.role_id = r.id
        WHERE u.id = ?
    ");
    $stmt->execute([$_SESSION['user_id']]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$row || $row['status'] !== 'active') {
        return [
            'role_id' => null,
            'role_name' => null,
            'has_manage_settings' => false,
        ];
    }

    return [
        'role_id' => $row['role_id'] !== null ? (int)$row['role_id'] : null,
        'role_name' => $row['role_name'] !== null ? (string)$row['role_name'] : null,
        'has_manage_settings' => hasPermission($pdo, 'manage_settings'),
    ];
}
