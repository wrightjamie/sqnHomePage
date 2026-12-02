<?php
require_once 'config.php';
require_once 'utils.php';
require_once 'document_helpers.php';

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    requirePermission($pdo, 'view_documents');
    $ctx = getCurrentUserDocumentContext($pdo);

    if (isset($_GET['id'])) {
        $stmt = $pdo->prepare("SELECT * FROM documents WHERE id = ?");
        $stmt->execute([$_GET['id']]);
        $doc = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$doc) {
            jsonError('Document not found', 404);
        }

        $accessRoles = json_decode((string)($doc['access_roles'] ?? '{}'), true);
        if (!is_array($accessRoles)) {
            $accessRoles = [];
        }
        $access = resolveDocumentAccess($accessRoles, $ctx['role_id'], $ctx['role_name'], $ctx['has_manage_settings']);
        if ($access === 'hidden') {
            jsonError('Forbidden: You do not have permission to view this document.', 403);
        }

        $doc['history'] = json_decode((string)$doc['history'], true) ?? [];
        $doc['can_edit'] = ($access === 'edit');
        if ($ctx['has_manage_settings']) {
            $doc['access_roles'] = $accessRoles;
        } else {
            unset($doc['access_roles']);
        }
        jsonResponse($doc);
    } elseif (isset($_GET['slug'])) {
        $stmt = $pdo->prepare("SELECT * FROM documents WHERE slug = ?");
        $stmt->execute([$_GET['slug']]);
        $doc = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$doc) {
            jsonError('Document not found', 404);
        }

        $accessRoles = json_decode((string)($doc['access_roles'] ?? '{}'), true);
        if (!is_array($accessRoles)) {
            $accessRoles = [];
        }
        $access = resolveDocumentAccess($accessRoles, $ctx['role_id'], $ctx['role_name'], $ctx['has_manage_settings']);
        if ($access === 'hidden') {
            jsonError('Forbidden: You do not have permission to view this document.', 403);
        }

        $doc['history'] = json_decode((string)$doc['history'], true) ?? [];
        $doc['can_edit'] = ($access === 'edit');
        if ($ctx['has_manage_settings']) {
            $doc['access_roles'] = $accessRoles;
        } else {
            unset($doc['access_roles']);
        }
        jsonResponse($doc);
    } else {
        $stmt = $pdo->query("SELECT id, title, issue_number, issue_date, slug, access_roles FROM documents ORDER BY title ASC");
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $visible = [];
        foreach ($rows as $row) {
            $accessRoles = json_decode((string)($row['access_roles'] ?? '{}'), true);
            if (!is_array($accessRoles)) {
                $accessRoles = [];
            }
            $access = resolveDocumentAccess($accessRoles, $ctx['role_id'], $ctx['role_name'], $ctx['has_manage_settings']);
            if ($access === 'hidden') {
                continue;
            }
            $row['can_edit'] = ($access === 'edit');
            unset($row['access_roles']);
            $visible[] = $row;
        }
        jsonResponse($visible);
    }
}

/**
 * Generates a unique slug for a document.
 * If the slug exists, it appends a number until it finds a unique one.
 *
 * @param PDO      $pdo       The database connection.
 * @param string   $slug      The initial slug string.
 * @param int|null $excludeId Optional document ID to exclude from the check (for updates).
 * @return string The unique slug string.
 */
function generateUniqueSlug($pdo, $slug, $excludeId = null) {
    if (empty($slug)) $slug = 'doc';
    $originalSlug = $slug;
    $count = 1;
    while (true) {
        if ($excludeId) {
            $stmt = $pdo->prepare("SELECT id FROM documents WHERE slug = ? AND id != ?");
            $stmt->execute([$slug, $excludeId]);
        } else {
            $stmt = $pdo->prepare("SELECT id FROM documents WHERE slug = ?");
            $stmt->execute([$slug]);
        }
        if (!$stmt->fetch()) break;
        $slug = $originalSlug . '-' . $count;
        $count++;
    }
    return $slug;
}

if ($method === 'POST') {
    requirePermission($pdo, 'manage_settings');
    $data = json_decode(file_get_contents('php://input'), true);
    if (!isset($data['title']) || !isset($data['content'])) {
        jsonError('Title and content required');
    }

    $issueNumber = (string)($data['issue_number'] ?? '1.0');
    $issueDate = date('Y-m-d');

    $slugInput = !empty($data['slug']) ? (string)$data['slug'] : trim(preg_replace('/[^a-z0-9]+/', '-', strtolower((string)$data['title'])), '-');
    $slug = generateUniqueSlug($pdo, $slugInput);

    $history = [];
    if (!empty($data['summary'])) {
        $history[] = [
            'issue_number' => $issueNumber,
            'issue_date' => $issueDate,
            'summary' => trim((string)$data['summary'])
        ];
    }

    $sanitizedContent = sanitizeRichHtml(trim((string)$data['content']));
    $accessRoles = sanitizeDocumentAccessRoles($data['access_roles'] ?? []);

    $stmt = $pdo->prepare("INSERT INTO documents (title, content, issue_number, issue_date, history, slug, access_roles) VALUES (?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        trim((string)$data['title']),
        $sanitizedContent,
        $issueNumber,
        $issueDate,
        json_encode($history),
        $slug,
        json_encode($accessRoles)
    ]);

    jsonResponse(['id' => $pdo->lastInsertId(), 'slug' => $slug]);
}

if ($method === 'PUT') {
    $data = json_decode(file_get_contents('php://input'), true);
    if (!isset($data['id']) || !isset($data['title']) || !isset($data['content'])) {
        jsonError('ID, title, and content required');
    }

    $ctx = getCurrentUserDocumentContext($pdo);

    // Fetch existing document to check permissions and version history
    $stmt = $pdo->prepare("SELECT issue_number, history, access_roles FROM documents WHERE id = ?");
    $stmt->execute([$data['id']]);
    $oldDoc = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$oldDoc) {
        jsonError('Document not found', 404);
    }

    $existingAccessRoles = json_decode((string)($oldDoc['access_roles'] ?? '{}'), true);
    if (!is_array($existingAccessRoles)) {
        $existingAccessRoles = [];
    }

    $access = resolveDocumentAccess($existingAccessRoles, $ctx['role_id'], $ctx['role_name'], $ctx['has_manage_settings']);
    if ($access !== 'edit') {
        jsonError('Forbidden: You do not have permission to edit this document.', 403);
    }

    $issueNumber = (string)($data['issue_number'] ?? $oldDoc['issue_number']);
    $issueDate = $data['issue_date'] ?? date('Y-m-d');
    $history = json_decode((string)$oldDoc['history'], true) ?? [];

    $slugInput = !empty($data['slug']) ? (string)$data['slug'] : trim(preg_replace('/[^a-z0-9]+/', '-', strtolower((string)$data['title'])), '-');
    $slug = generateUniqueSlug($pdo, $slugInput, $data['id']);

    if ($issueNumber !== $oldDoc['issue_number']) {
        $issueDate = date('Y-m-d'); // Auto update date on version bump
        if (!empty($data['summary'])) {
            $history[] = [
                'issue_number' => $issueNumber,
                'issue_date' => $issueDate,
                'summary' => trim((string)$data['summary'])
            ];
        }
    }

    $sanitizedContent = sanitizeRichHtml(trim((string)$data['content']));
    $newAccessRoles = ($ctx['has_manage_settings'] && array_key_exists('access_roles', $data))
        ? sanitizeDocumentAccessRoles($data['access_roles'])
        : $existingAccessRoles;

    $stmt = $pdo->prepare("UPDATE documents SET title = ?, content = ?, issue_number = ?, issue_date = ?, history = ?, slug = ?, access_roles = ? WHERE id = ?");
    $stmt->execute([
        trim((string)$data['title']),
        $sanitizedContent,
        $issueNumber,
        $issueDate,
        json_encode($history),
        $slug,
        json_encode($newAccessRoles),
        $data['id']
    ]);

    jsonResponse(['success' => true, 'slug' => $slug]);
}

if ($method === 'DELETE') {
    requirePermission($pdo, 'manage_settings');
    $data = json_decode(file_get_contents('php://input'), true);
    if (!isset($data['id'])) {
        jsonError('ID required');
    }

    $stmt = $pdo->prepare("DELETE FROM documents WHERE id = ?");
    $stmt->execute([$data['id']]);
    jsonResponse(['success' => true]);
}

jsonError('Method not allowed', 405);
