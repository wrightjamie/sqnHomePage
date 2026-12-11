<?php
// api/utils.php

/**
 * Generates a thumbnail for an image using PHP GD.
 *
 * @param string $source    Path to the source image.
 * @param string $dest      Path to save the generated thumbnail.
 * @param int    $maxWidth  Maximum width of the thumbnail (default 300).
 * @param int    $maxHeight Maximum height of the thumbnail (default 300).
 * @return bool True on success, false on failure.
 */
function generateThumbnail($source, $dest, $maxWidth = 300, $maxHeight = 300) {
    if (!extension_loaded('gd')) return false;
    
    $info = getimagesize($source);
    if (!$info) return false;
    
    $mime = $info['mime'];
    switch ($mime) {
        case 'image/jpeg': $img = imagecreatefromjpeg($source); break;
        case 'image/png': $img = imagecreatefrompng($source); break;
        case 'image/gif': $img = imagecreatefromgif($source); break;
        case 'image/webp': $img = imagecreatefromwebp($source); break;
        default: return false;
    }
    if (!$img) return false;
    
    // Handle EXIF orientation for JPEGs (fixes 90 degree rotation issues from cameras/phones)
    if ($mime == 'image/jpeg' && function_exists('exif_read_data')) {
        $exif = @exif_read_data($source);
        if ($exif && isset($exif['Orientation'])) {
            switch ($exif['Orientation']) {
                case 3:
                    $img = imagerotate($img, 180, 0);
                    break;
                case 6:
                    $img = imagerotate($img, -90, 0);
                    break;
                case 8:
                    $img = imagerotate($img, 90, 0);
                    break;
            }
        }
    }
    
    $srcW = imagesx($img);
    $srcH = imagesy($img);
    $ratio = min($maxWidth / $srcW, $maxHeight / $srcH);
    if ($ratio >= 1) {
        $newW = $srcW; $newH = $srcH;
    } else {
        $newW = (int)($srcW * $ratio);
        $newH = (int)($srcH * $ratio);
    }
    
    $thumb = imagecreatetruecolor($newW, $newH);
    if ($mime == 'image/png' || $mime == 'image/webp' || $mime == 'image/gif') {
        imagealphablending($thumb, false);
        imagesavealpha($thumb, true);
        $transparent = imagecolorallocatealpha($thumb, 255, 255, 255, 127);
        imagefilledrectangle($thumb, 0, 0, $newW, $newH, $transparent);
    }
    
    imagecopyresampled($thumb, $img, 0, 0, 0, 0, $newW, $newH, $srcW, $srcH);
    
    switch ($mime) {
        case 'image/jpeg': imagejpeg($thumb, $dest, 85); break;
        case 'image/png': imagepng($thumb, $dest); break;
        case 'image/gif': imagegif($thumb, $dest); break;
        case 'image/webp': imagewebp($thumb, $dest, 85); break;
    }
    imagedestroy($img);
    imagedestroy($thumb);
    return true;
}

/**
 * Validates an uploaded image file by size, finfo MIME type, and getimagesize header check.
 *
 * @param string $tmpPath  Path to the uploaded temporary file.
 * @param int    $fileSize File size in bytes.
 * @param int    $maxBytes Maximum allowed file size in bytes (default 10 MB).
 * @return string|null Canonical file extension ('jpg', 'png', 'gif', 'webp') or null if invalid.
 */
function validateImageFile(string $tmpPath, int $fileSize, int $maxBytes = 10485760): ?string {
    if ($fileSize <= 0 || $fileSize > $maxBytes || !is_file($tmpPath)) {
        return null;
    }

    $allowedMimes = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/gif' => 'gif',
        'image/webp' => 'webp',
    ];

    $detectedMime = null;
    if (function_exists('finfo_open')) {
        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        if ($finfo !== false) {
            $detectedMime = finfo_file($finfo, $tmpPath) ?: null;
            finfo_close($finfo);
        }
    }

    $info = @getimagesize($tmpPath);
    if (!$info || empty($info['mime'])) {
        return null;
    }

    $headerMime = $info['mime'];
    if ($detectedMime !== null && $detectedMime !== $headerMime) {
        return null;
    }

    return $allowedMimes[$headerMime] ?? null;
}

/**
 * Handles image upload, validates MIME/content, saves to disk with a safe generated filename,
 * generates a thumbnail, inserts into DB, and returns the created image record.
 *
 * @param PDO          $pdo         The database connection.
 * @param string       $fileField   The name of the file input field (default 'image_file').
 * @param string       $title       The title of the image.
 * @param string       $description The description of the image.
 * @param string|array $tags        JSON encoded array of tags or array of tag strings.
 * @return array|null Image record array on success, or null on failure/validation error.
 */
function handleImageUploadWithRecord($pdo, $fileField = 'image_file', $title = '', $description = '', $tags = '[]'): ?array {
    if (!isset($_FILES[$fileField]) || $_FILES[$fileField]['error'] !== UPLOAD_ERR_OK) {
        return null;
    }

    $tmpName = $_FILES[$fileField]['tmp_name'] ?? '';
    $fileSize = (int)($_FILES[$fileField]['size'] ?? 0);

    if (!is_uploaded_file($tmpName)) {
        return null;
    }

    $ext = validateImageFile($tmpName, $fileSize);
    if ($ext === null) {
        return null;
    }

    $uploadDir = __DIR__ . '/../uploads/';
    if (!is_dir($uploadDir)) {
        mkdir($uploadDir, 0755, true);
    }

    $filename = time() . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
    $targetPath = $uploadDir . $filename;
    if (!move_uploaded_file($tmpName, $targetPath)) {
        return null;
    }

    $thumbDest = $uploadDir . 'thumb_' . $filename;
    $thumbOk = generateThumbnail($targetPath, $thumbDest);

    if (is_array($tags)) {
        $tagsArr = array_values(array_filter(array_map('strval', $tags), static fn($t) => trim($t) !== ''));
        $tagsJson = json_encode($tagsArr);
    } else {
        $decodedTags = json_decode((string)$tags, true);
        $tagsArr = is_array($decodedTags) ? $decodedTags : [];
        $tagsJson = json_encode($tagsArr);
    }

    $stmt = $pdo->prepare("INSERT INTO images (filename, title, description, tags) VALUES (?, ?, ?, ?)");
    $stmt->execute([$filename, (string)$title, (string)$description, $tagsJson]);

    return [
        'id' => (int)$pdo->lastInsertId(),
        'filename' => $filename,
        'url' => 'uploads/' . $filename,
        'thumb_url' => ($thumbOk && file_exists($thumbDest)) ? 'uploads/thumb_' . $filename : 'uploads/' . $filename,
        'title' => (string)$title,
        'description' => (string)$description,
        'tags' => $tagsArr,
        'focus_x' => 50,
        'focus_y' => 50,
    ];
}

/**
 * Handles image upload, saves to disk, generates thumbnail, and inserts into DB.
 *
 * @param PDO          $pdo         The database connection.
 * @param string       $fileField   The name of the file input field (default 'image_file').
 * @param string       $title       The title of the image.
 * @param string       $description The description of the image.
 * @param string|array $tags        JSON encoded array of tags.
 * @return string|null The URL of the uploaded image on success, or null on failure.
 */
function handleImageUpload($pdo, $fileField = 'image_file', $title = '', $description = '', $tags = '[]') {
    $record = handleImageUploadWithRecord($pdo, $fileField, $title, $description, $tags);
    return $record ? $record['url'] : null;
}

/**
 * Checks whether a redirect target is a safe local index.php relative URL.
 *
 * @param string $url Candidate redirect URL.
 * @return bool True if safe relative redirect, false otherwise.
 */
function isSafeRedirectUrl(string $url): bool {
    $trimmed = trim($url);
    if ($trimmed === '' || preg_match('/[\x00-\x1F\x7F\\\\]/', $trimmed)) {
        return false;
    }
    if (strpos($trimmed, '//') === 0) {
        return false;
    }
    if (preg_match('/^[a-zA-Z][a-zA-Z0-9+.-]*:/', $trimmed)) {
        return false;
    }
    $normalized = ltrim($trimmed, '/');
    return preg_match('/^index\.php(?:\?[^\r\n]*)?$/', $normalized) === 1;
}

/**
 * Sanitizes rich HTML content (e.g., from Quill) against XSS using DOMDocument allowlisting.
 *
 * Strips dangerous elements/subtrees (<script>, <style>, <iframe>, <svg>, etc.),
 * event-handler attributes, inline styles, and unsafe URI schemes.
 *
 * @param string $html Raw HTML input.
 * @return string Sanitized HTML safe for rendering.
 */
function sanitizeRichHtml(string $html): string {
    if (trim($html) === '') {
        return '';
    }

    $stripSubtreeTags = ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'svg', 'math', 'meta', 'link', 'base'];
    $allowedTags = [
        'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'sub', 'sup',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote',
        'pre', 'code', 'hr', 'a', 'img', 'span', 'div', 'table', 'thead',
        'tbody', 'tr', 'th', 'td'
    ];
    $classAllowedTags = ['span', 'div', 'p', 'li', 'ol', 'ul', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'code', 'blockquote'];

    $prevUseErrors = libxml_use_internal_errors(true);
    $doc = new DOMDocument('1.0', 'UTF-8');
    $wrapped = '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body><div id="__sanitize_root__">' . $html . '</div></body></html>';
    $doc->loadHTML('<?xml encoding="UTF-8">' . $wrapped, LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD);

    $root = null;
    foreach ($doc->getElementsByTagName('div') as $div) {
        if ($div->getAttribute('id') === '__sanitize_root__') {
            $root = $div;
            break;
        }
    }

    if (!$root) {
        libxml_clear_errors();
        libxml_use_internal_errors($prevUseErrors);
        return '';
    }

    $sanitizeNode = static function (DOMNode $node) use (&$sanitizeNode, $stripSubtreeTags, $allowedTags, $classAllowedTags): void {
        $children = [];
        foreach ($node->childNodes as $child) {
            $children[] = $child;
        }

        foreach ($children as $child) {
            if ($child->nodeType !== XML_ELEMENT_NODE) {
                if ($child->nodeType === XML_COMMENT_NODE) {
                    $node->removeChild($child);
                }
                continue;
            }

            /** @var DOMElement $child */
            $tag = strtolower($child->tagName);

            if (in_array($tag, $stripSubtreeTags, true)) {
                $node->removeChild($child);
                continue;
            }

            $sanitizeNode($child);

            if (!in_array($tag, $allowedTags, true)) {
                while ($child->firstChild) {
                    $node->insertBefore($child->firstChild, $child);
                }
                $node->removeChild($child);
                continue;
            }

            $attrNames = [];
            foreach ($child->attributes as $attr) {
                $attrNames[] = $attr->nodeName;
            }

            foreach ($attrNames as $attrName) {
                $lowerAttr = strtolower($attrName);
                $val = $child->getAttribute($attrName);

                if ($tag === 'a' && $lowerAttr === 'href') {
                    $cleanHref = trim($val);
                    if (preg_match('/[\x00-\x1F\x7F]/', $cleanHref) || !preg_match('/^(?:https?:\/\/|mailto:|uploads\/|index\.php|#)/i', $cleanHref)) {
                        $child->removeAttribute($attrName);
                    }
                    continue;
                }

                if ($tag === 'a' && $lowerAttr === 'target') {
                    if (strtolower(trim($val)) === '_blank') {
                        $child->setAttribute('target', '_blank');
                        $child->setAttribute('rel', 'noopener noreferrer');
                    } else {
                        $child->removeAttribute($attrName);
                    }
                    continue;
                }

                if ($tag === 'a' && $lowerAttr === 'rel') {
                    // Only keep safe rel tokens; target=_blank enforces noopener noreferrer above
                    if ($child->getAttribute('target') === '_blank') {
                        $child->setAttribute('rel', 'noopener noreferrer');
                    } else {
                        $child->removeAttribute($attrName);
                    }
                    continue;
                }

                if ($tag === 'img' && $lowerAttr === 'src') {
                    $cleanSrc = trim($val);
                    if (preg_match('/[\x00-\x1F\x7F]/', $cleanSrc) || !preg_match('/^(?:https?:\/\/|uploads\/|images\/|assets\/)/i', $cleanSrc)) {
                        $child->removeAttribute($attrName);
                    }
                    continue;
                }

                if ($tag === 'img' && $lowerAttr === 'alt') {
                    continue;
                }

                if (in_array($tag, $classAllowedTags, true) && $lowerAttr === 'class') {
                    if (preg_match('/^(?:ql-[a-z0-9-]+|\s)+$/i', $val)) {
                        continue;
                    }
                    $child->removeAttribute($attrName);
                    continue;
                }

                $child->removeAttribute($attrName);
            }
        }
    };

    $sanitizeNode($root);

    $output = '';
    foreach ($root->childNodes as $child) {
        $output .= $doc->saveHTML($child);
    }

    libxml_clear_errors();
    libxml_use_internal_errors($prevUseErrors);

    return $output;
}
/**
 * Checks if the currently logged in user (or Guest) has a specific permission.
 *
 * @param PDO    $pdo            The database connection.
 * @param string $permissionName The name of the permission to check.
 * @return bool True if the user has the permission, false otherwise.
 */
function hasPermission($pdo, $permissionName) {
    if (!isset($_SESSION['user_id'])) {
        // Unauthenticated user -> Check Guest role
        $stmt = $pdo->prepare("
            SELECT 1
            FROM roles r
            JOIN role_permissions rp ON r.id = rp.role_id
            JOIN permissions p ON rp.permission_id = p.id
            WHERE r.name = 'Guest' AND p.name = ?
        ");
        $stmt->execute([$permissionName]);
        return $stmt->fetch() !== false;
    }

    $stmt = $pdo->prepare("
        SELECT 1
        FROM users u
        JOIN role_permissions rp ON u.role_id = rp.role_id
        JOIN permissions p ON rp.permission_id = p.id
        WHERE u.id = ? AND u.status = 'active' AND p.name = ?
    ");
    $stmt->execute([$_SESSION['user_id'], $permissionName]);

    return $stmt->fetch() !== false;
}

/**
 * Checks if the user has permission to view a page.
 * If not, redirects to a login prompt or displays a 403 Forbidden message.
 *
 * @param PDO    $pdo            The database connection.
 * @param string $permissionName The required permission.
 * @return void
 */
function requirePagePermission($pdo, $permissionName) {
    if (!hasPermission($pdo, $permissionName)) {
        if (isset($_SESSION['user_id'])) {
            http_response_code(403);
            die("<h1>403 Forbidden</h1><p>You do not have the required role permissions to view this page.</p><a href='index.php?page=displayboard'>Return to Home</a>");
        } else {
            $currentPage = $_SERVER['REQUEST_URI'] ?? 'index.php?page=displayboard';
            // Strip any leading slashes or directories to keep it relative to root for safety
            $currentPage = ltrim(str_replace(dirname($_SERVER['PHP_SELF'] ?? ''), '', $currentPage), '/');
            if (empty($currentPage) || !isSafeRedirectUrl($currentPage)) $currentPage = 'index.php?page=displayboard';
            header("Location: index.php?page=login&redirect=" . urlencode($currentPage));
            die();
        }
    }
}

/**
 * Checks if the currently logged in user has a specific permission.
 * If not, sends a 403 JSON error and exits execution.
 *
 * @param PDO    $pdo            The database connection.
 * @param string $permissionName The required permission.
 * @return void
 */
function requirePermission($pdo, $permissionName) {
    if (!hasPermission($pdo, $permissionName)) {
        jsonError('Forbidden: You do not have permission to perform this action.', 403);
    }
}

/**
 * Standard JSON Success Response.
 * Outputs a JSON object containing `{success: true, data: ...}`.
 *
 * @param mixed $data       The data payload to include in the response.
 * @param int   $statusCode HTTP status code (default 200).
 * @param bool  $exit       Whether to exit the script after sending the response (default true).
 * @return void
 */
function jsonResponse($data, $statusCode = 200, $exit = true) {
    http_response_code($statusCode);
    header('Content-Type: application/json');
    header('Cache-Control: no-cache, no-store, must-revalidate');
    header('Pragma: no-cache');
    header('Expires: 0');
    echo json_encode(['success' => true, 'data' => $data]);
    if($exit) exit;
}

/**
 * Standard JSON Error Response.
 * Outputs a JSON object containing `{success: false, error: ...}`.
 *
 * @param string $message    The error message.
 * @param int    $statusCode HTTP status code (default 400).
 * @param bool   $exit       Whether to exit the script after sending the response (default true).
 * @return void
 */
function jsonError($message, $statusCode = 400, $exit = true) {
    http_response_code($statusCode);
    header('Content-Type: application/json');
    echo json_encode(['success' => false, 'error' => $message]);
    if($exit) exit;
}

/**
 * Determines whether kiosk (slideshow-only) mode is enabled via the `kiosk` URL parameter.
 * Accepts `?kiosk`, `?kiosk=1`, `?kiosk=true`, etc., while rejecting `0`, `false`, `off`, `no`.
 *
 * @return bool
 */
function isKioskModeRequest(): bool {
    if (!array_key_exists('kiosk', $_GET)) {
        return false;
    }
    $val = strtolower(trim((string)$_GET['kiosk']));
    return !in_array($val, ['0', 'false', 'off', 'no'], true);
}

const DISPLAYBOARD_LAST_UPDATED_KEY = 'displayboard_last_updated';

/**
 * Reads the monotonic millisecond timestamp tracking the latest displayboard-relevant DB update.
 *
 * @param PDO $pdo Active SQLite PDO connection.
 * @return int Monotonic millisecond timestamp, or 0 if not yet initialized.
 */
function getDisplayboardLastUpdated(PDO $pdo): int {
    try {
        $stmt = $pdo->prepare("SELECT `value` FROM settings WHERE `key` = ?");
        $stmt->execute([DISPLAYBOARD_LAST_UPDATED_KEY]);
        $val = $stmt->fetchColumn();
        if ($val !== false && is_numeric($val)) {
            return (int)$val;
        }
    } catch (PDOException $e) {
        return 0;
    }
    return 0;
}

/**
 * Advances and persists the monotonic displayboard_last_updated timestamp in settings.
 *
 * Guarantees strict monotonicity (`max($current + 1, $nowMs)`) even across sub-millisecond writes.
 *
 * @param PDO      $pdo   Active SQLite PDO connection.
 * @param int|null $nowMs Optional millisecond timestamp override for deterministic tests.
 * @return int Newly persisted millisecond timestamp.
 */
function touchDisplayboardLastUpdated(PDO $pdo, ?int $nowMs = null): int {
    $current = getDisplayboardLastUpdated($pdo);
    $candidate = $nowMs ?? (int)round(microtime(true) * 1000);
    $next = max($current + 1, $candidate);

    $stmt = $pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)");
    $stmt->execute([DISPLAYBOARD_LAST_UPDATED_KEY, (string)$next]);

    return $next;
}

/**
 * Computes a short deterministic fingerprint over VERSION and core displayboard assets
 * so connected displays can automatically trigger a full page reload after code updates.
 *
 * @param string|null $rootDir Optional repository root directory override for testing.
 * @return string 12-character hex asset version hash.
 */
function getDisplayboardAssetVersion(?string $rootDir = null): string {
    $dir = rtrim($rootDir ?? dirname(__DIR__), '/\\');
    $relativePaths = [
        'VERSION',
        'pages/displayboard.php',
        'components/menu.php',
        'components/swoosh.php',
        'components/kiosk_guard.php',
        'css/core.css',
        'css/components.css',
        'css/pages/index.css',
        'js/display-board.js',
        'js/api.js',
        'js/utils/displayboard-sync.js',
        'js/utils/map-slides.js',
        'js/utils/org-chart-slides.js',
        'js/utils/flights-slides.js',
        'js/utils/kiosk.js',
        'js/utils/sanitize.js',
    ];

    $parts = [];
    foreach ($relativePaths as $relPath) {
        $fullPath = $dir . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $relPath);
        if (!is_file($fullPath)) {
            continue;
        }
        if ($relPath === 'VERSION') {
            $parts[] = 'VERSION:' . trim((string)file_get_contents($fullPath));
        }
        $mtime = @filemtime($fullPath);
        $size = @filesize($fullPath);
        $parts[] = $relPath . ':' . ($mtime !== false ? $mtime : 0) . ':' . ($size !== false ? $size : 0);
    }

    return substr(sha1(implode('|', $parts)), 0, 12);
}
?>
