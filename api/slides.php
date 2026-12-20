<?php
// api/slides.php
require_once 'config.php';
require_once 'utils.php';
require_once 'awards_helpers.php';
require_once 'squadron_helpers.php';

$method = $_SERVER['REQUEST_METHOD'];
$action = $_GET['action'] ?? '';

/**
 * Injects image focus coordinates into the slide content data.
 * Modifies the provided slides array in-place.
 *
 * @param PDO   $pdo    The database connection.
 * @param array $slides Array of slide records passed by reference.
 * @return void
 */
function injectFocusCoordinates($pdo, &$slides) {
    if (!$slides) return;

    $decodedByIndex = [];
    $filenames = [];
    foreach ($slides as $idx => $slide) {
        $type = $slide['type'] ?? '';
        if ($type === 'image' || $type === 'gallery' || $type === 'awards') {
            $contentObj = json_decode((string)$slide['content'], true);
            if (is_array($contentObj) && !empty($contentObj['imageUrl'])) {
                $filename = basename((string)$contentObj['imageUrl']);
                if ($filename !== '') {
                    $decodedByIndex[$idx] = [$filename, $contentObj];
                    $filenames[$filename] = true;
                }
            }
        }
    }

    if (empty($filenames)) {
        return;
    }

    $uniqueNames = array_keys($filenames);
    $placeholders = implode(',', array_fill(0, count($uniqueNames), '?'));
    $stmtImg = $pdo->prepare("SELECT filename, focus_x, focus_y FROM images WHERE filename IN ({$placeholders})");
    $stmtImg->execute($uniqueNames);

    $focusMap = [];
    while ($row = $stmtImg->fetch(PDO::FETCH_ASSOC)) {
        $focusMap[$row['filename']] = [
            'focusX' => $row['focus_x'],
            'focusY' => $row['focus_y'],
        ];
    }

    foreach ($decodedByIndex as $idx => [$filename, $contentObj]) {
        if (isset($focusMap[$filename])) {
            $contentObj['focusX'] = $focusMap[$filename]['focusX'];
            $contentObj['focusY'] = $focusMap[$filename]['focusY'];
            $slides[$idx]['content'] = json_encode($contentObj);
        }
    }
}

/**
 * Builds the JSON content payload for a slide from request data.
 *
 * @param PDO    $pdo  Database connection.
 * @param string $type Slide type ('text', 'image', 'programme', 'qr').
 * @param array  $data Request payload.
 * @return string JSON-encoded slide content.
 */
function buildSlideContent(PDO $pdo, string $type, array $data): string {
    $contentObj = ['title' => (string)($data['title'] ?? '')];
    if ($type === 'text') {
        $contentObj['body'] = sanitizeRichHtml((string)($data['body'] ?? ''));
    } elseif ($type === 'image') {
        $uploadedUrl = handleImageUpload($pdo);
        if ($uploadedUrl) {
            $contentObj['imageUrl'] = $uploadedUrl;
        } elseif (!empty($data['existing_image_url'])) {
            $contentObj['imageUrl'] = $data['existing_image_url'];
        } elseif (!empty($data['imageUrl'])) {
            $contentObj['imageUrl'] = $data['imageUrl'];
        }
        if (isset($data['focusX'])) {
            $contentObj['focusX'] = $data['focusX'];
            $contentObj['focusY'] = $data['focusY'];
        }
        if (isset($data['description'])) {
            $contentObj['description'] = $data['description'];
        }
    } elseif ($type === 'programme') {
        $contentObj['mode'] = $data['mode'] ?? 'next';
        $contentObj['specificDate'] = $data['specificDate'] ?? '';
    } elseif ($type === 'qr') {
        $contentObj['qrData'] = $data['qr_data'] ?? $data['qrData'] ?? '';
        $contentObj['description'] = $data['description'] ?? '';
    } elseif ($type === 'awards') {
        $allowedModes = ['individual', 'honour', 'recent', 'summary'];
        $mode = in_array(($data['mode'] ?? 'recent'), $allowedModes, true) ? (string)$data['mode'] : 'recent';
        $allowedTimelines = ['1m', '3m', '6m', 'since', 'all'];
        $defaultTimeline = $mode === 'summary' ? 'all' : '3m';
        $timeline = in_array(($data['timeline'] ?? $defaultTimeline), $allowedTimelines, true)
            ? (string)$data['timeline']
            : $defaultTimeline;

        $contentObj['mode'] = $mode;
        $contentObj['timeline'] = $timeline;
        $contentObj['sinceDate'] = trim((string)($data['sinceDate'] ?? ''));
        $contentObj['category'] = trim((string)($data['category'] ?? ($mode === 'honour' ? 'DofE' : 'all')));
        $contentObj['highestOnly'] = array_key_exists('highestOnly', $data) ? (bool)$data['highestOnly'] : true;
        $contentObj['hideEmptyCategories'] = array_key_exists('hideEmptyCategories', $data) ? (bool)$data['hideEmptyCategories'] : true;

        $uploadedUrl = handleImageUpload($pdo);
        if ($uploadedUrl) {
            $contentObj['imageUrl'] = $uploadedUrl;
        } elseif (!empty($data['existing_image_url'])) {
            $contentObj['imageUrl'] = (string)$data['existing_image_url'];
        } elseif (!empty($data['imageUrl'])) {
            $contentObj['imageUrl'] = (string)$data['imageUrl'];
        }
        if (isset($data['focusX'])) {
            $contentObj['focusX'] = $data['focusX'];
            $contentObj['focusY'] = $data['focusY'];
        }

        $contentObj['rank'] = normalizeCadetRank((string)($data['rank'] ?? 'Cdt'));
        $rawRecipient = trim((string)($data['recipient'] ?? ''));
        $contentObj['recipient'] = $rawRecipient !== '' ? (normalizeInitialSurname($rawRecipient) ?? '') : '';
        $contentObj['level'] = trim((string)($data['level'] ?? ''));
        $contentObj['awardedDate'] = trim((string)($data['awardedDate'] ?? ''));
        $contentObj['description'] = trim((string)($data['description'] ?? ''));
    } elseif ($type === 'map') {
        $contentObj = buildMapSlideContent($data);
    } elseif ($type === 'org_chart') {
        $contentObj = buildOrgChartSlideContent($data);
    } elseif ($type === 'flights') {
        $contentObj = buildFlightsSlideContent($data);
    }
    return (string)json_encode($contentObj);
}

// Check if it's a public request (fetching active slide set)
if ($method === 'GET' && $action === 'active_set') {
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }
    requirePermission($pdo, 'view_displayboard');
    $stmt = $pdo->query("SELECT * FROM slide_sets WHERE is_active = 1 ORDER BY display_order ASC");
    $activeSets = $stmt->fetchAll();
    
    if (count($activeSets) > 0) {
        // Fetch slides for all active sets
        $allSets = [];
        $stmtSlides = $pdo->prepare("SELECT * FROM slides WHERE slide_set_id = ? ORDER BY display_order ASC");
        
        foreach ($activeSets as $set) {
            $stmtSlides->execute([$set['id']]);
            $slides = $stmtSlides->fetchAll();
            injectFocusCoordinates($pdo, $slides);
            $set['slides'] = $slides;
            $allSets[] = $set;
        }
        
        jsonResponse([
            'sets' => $allSets,
            'last_updated' => getDisplayboardLastUpdated($pdo),
            'server_date' => date('Y-m-d'),
            'asset_version' => getDisplayboardAssetVersion()
        ]);
    } else {
        jsonResponse([
            'sets' => [],
            'last_updated' => getDisplayboardLastUpdated($pdo),
            'server_date' => date('Y-m-d'),
            'asset_version' => getDisplayboardAssetVersion()
        ]);
    }
    exit;
}

// Lightweight polling endpoint for display board update checks
if ($method === 'GET' && $action === 'check_updates') {
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }
    requirePermission($pdo, 'view_displayboard');
    jsonResponse([
        'last_updated' => getDisplayboardLastUpdated($pdo),
        'server_date' => date('Y-m-d'),
        'asset_version' => getDisplayboardAssetVersion()
    ]);
    exit;
}

// Ensure user has edit_slides permission for all other actions
requirePermission($pdo, 'edit_slides');

if ($method !== 'GET' && $method !== 'HEAD') {
    requireCsrfToken();
}

$data = getRequestData($method);

if ($method === 'GET') {
    if ($action === 'list_sets') {
        $stmt = $pdo->query("SELECT * FROM slide_sets ORDER BY display_order ASC, id ASC");
        jsonResponse(['sets' => $stmt->fetchAll()]);
    } elseif ($action === 'list_slides') {
        $setId = $_GET['set_id'] ?? 0;
        $stmt = $pdo->prepare("SELECT * FROM slides WHERE slide_set_id = ? ORDER BY display_order ASC");
        $stmt->execute([$setId]);
        $slides = $stmt->fetchAll();
        injectFocusCoordinates($pdo, $slides);
        jsonResponse(['slides' => $slides]);
    }
} elseif ($method === 'POST') {
    if ($action === 'create_set') {
        $name = trim((string)($data['name'] ?? 'New Set'));
        $icon = trim((string)($data['icon'] ?? 'folder'));
        if ($name === '') $name = 'New Set';
        $stmt = $pdo->prepare("INSERT INTO slide_sets (name, icon) VALUES (?, ?)");
        $stmt->execute([$name, $icon]);
        $setId = $pdo->lastInsertId();
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['id' => $setId]);
    } elseif ($action === 'create_slide') {
        $setId = $data['slide_set_id'] ?? null;
        $type = $data['type'] ?? '';
        if (!$setId || !in_array($type, ['text', 'image', 'programme', 'qr', 'awards', 'map', 'org_chart', 'flights'], true)) {
            jsonError('Valid slide_set_id and type required', 400);
        }
        $content = buildSlideContent($pdo, $type, $data);

        $stmt = $pdo->prepare("SELECT MAX(display_order) FROM slides WHERE slide_set_id = ?");
        $stmt->execute([$setId]);
        $order = ($stmt->fetchColumn() ?? 0) + 1;
        
        $stmt = $pdo->prepare("INSERT INTO slides (slide_set_id, type, content, display_order) VALUES (?, ?, ?, ?)");
        $stmt->execute([$setId, $type, $content, $order]);
        $slideId = $pdo->lastInsertId();
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['id' => $slideId]);
    } elseif ($action === 'update_slide') {
        $slideId = $data['slide_id'] ?? null;
        $type = $data['type'] ?? '';
        if (!$slideId || !in_array($type, ['text', 'image', 'programme', 'qr', 'awards', 'map', 'org_chart', 'flights'], true)) {
            jsonError('Valid slide_id and type required', 400);
        }
        $content = buildSlideContent($pdo, $type, $data);

        $stmt = $pdo->prepare("UPDATE slides SET type = ?, content = ? WHERE id = ?");
        $stmt->execute([$type, $content, $slideId]);
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['message' => 'Success']);
    } elseif ($action === 'set_active') {
        $setId = $data['set_id'] ?? null;
        if (!$setId) {
            jsonError('set_id required', 400);
        }
        
        // Toggle the active status instead of making it the only active set
        $stmt = $pdo->prepare("SELECT is_active FROM slide_sets WHERE id = ?");
        $stmt->execute([$setId]);
        $currentState = $stmt->fetchColumn();
        $newState = $currentState ? 0 : 1;
        
        $stmt = $pdo->prepare("UPDATE slide_sets SET is_active = ? WHERE id = ?");
        $stmt->execute([$newState, $setId]);
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['message' => 'Success']);
    } elseif ($action === 'reorder_slides') {
        $orderedIds = $data['ordered_ids'] ?? [];
        $order = 1;
        try {
            $pdo->beginTransaction();
            $stmt = $pdo->prepare("UPDATE slides SET display_order = ? WHERE id = ?");
            foreach ($orderedIds as $id) {
                $stmt->execute([$order, $id]);
                $order++;
            }
            touchDisplayboardLastUpdated($pdo);
            $pdo->commit();
            jsonResponse(['message' => 'Success']);
        } catch (PDOException $e) {
            $pdo->rollBack();
            jsonError(IS_DEBUG ? $e->getMessage() : 'Database error', 500);
        }
    } elseif ($action === 'reorder_sets') {
        $orderedIds = $data['ordered_ids'] ?? [];
        $order = 1;
        try {
            $pdo->beginTransaction();
            $stmt = $pdo->prepare("UPDATE slide_sets SET display_order = ? WHERE id = ?");
            foreach ($orderedIds as $id) {
                $stmt->execute([$order, $id]);
                $order++;
            }
            touchDisplayboardLastUpdated($pdo);
            $pdo->commit();
            jsonResponse(['message' => 'Success']);
        } catch (PDOException $e) {
            $pdo->rollBack();
            jsonError(IS_DEBUG ? $e->getMessage() : 'Database error', 500);
        }
    }
} elseif ($method === 'DELETE') {
    if ($action === 'delete_slide') {
        $id = $_GET['id'] ?? 0;
        $stmt = $pdo->prepare("DELETE FROM slides WHERE id = ?");
        $stmt->execute([$id]);
        touchDisplayboardLastUpdated($pdo);
        jsonResponse(['message' => 'Success']);
    }
}
?>
