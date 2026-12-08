<?php
/**
 * CLI utility to extract the 58 official RAFAC badge PNGs from a saved Dashy HTML
 * file (or extracted badge lines dump) into images/badges/<category>/<level>.png,
 * optimizing oversized PNGs down to <= 360px while preserving alpha transparency.
 *
 * Usage:
 *   php scripts/extract-dashy-badges.php <path-to-dashy-html-or-dump>
 */

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    exit("CLI only.\n");
}

$inputPath = $argv[1] ?? '';
if ($inputPath === '' || !is_file($inputPath)) {
    fwrite(STDERR, "Usage: php scripts/extract-dashy-badges.php <input-file>\n");
    exit(1);
}

/**
 * Converts a category or badge level name to a deterministic lowercase kebab-case slug.
 * Matches JS slugifyAwardToken() identically.
 *
 * @param string $text Raw category or level label.
 * @return string Slugified token.
 */
function slugifyAwardToken(string $text): string {
    $decoded = html_entity_decode(trim($text), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $slug = preg_replace('/[^a-z0-9]+/', '-', strtolower($decoded));
    return trim((string)$slug, '-');
}

$content = file_get_contents($inputPath);
if ($content === false) {
    fwrite(STDERR, "Failed to read input file: {$inputPath}\n");
    exit(1);
}

$pattern = '/level-summary-card__title">([^<]+)<\/h3>|pts-stats-summary-badge"[^>]*src="data:image\/png;base64,([A-Za-z0-9+\/=]+)"[^>]*title="([^"]+)"/';
preg_match_all($pattern, $content, $matches, PREG_SET_ORDER);

$outRoot = __DIR__ . '/../images/badges';
if (!is_dir($outRoot) && !mkdir($outRoot, 0755, true)) {
    fwrite(STDERR, "Failed to create output root: {$outRoot}\n");
    exit(1);
}

$currentCategory = '';
$count = 0;
$seen = [];
$hasGd = extension_loaded('gd');

foreach ($matches as $m) {
    if (!empty($m[1])) {
        $currentCategory = html_entity_decode(trim($m[1]), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        continue;
    }

    if ($currentCategory === '' || empty($m[2]) || empty($m[3])) {
        continue;
    }

    $b64 = $m[2];
    $level = html_entity_decode(trim($m[3]), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $catSlug = slugifyAwardToken($currentCategory);
    $lvlSlug = slugifyAwardToken($level);

    if ($catSlug === '' || $lvlSlug === '') {
        continue;
    }

    $bytes = base64_decode($b64, true);
    if ($bytes === false || strlen($bytes) < 24) {
        fwrite(STDERR, "Skipping invalid base64 for {$currentCategory} / {$level}\n");
        continue;
    }

    $catDir = $outRoot . '/' . $catSlug;
    if (!is_dir($catDir) && !mkdir($catDir, 0755, true)) {
        fwrite(STDERR, "Failed to create directory: {$catDir}\n");
        exit(1);
    }

    $destPath = $catDir . '/' . $lvlSlug . '.png';
    $written = false;

    if ($hasGd) {
        $srcImg = @imagecreatefromstring($bytes);
        if ($srcImg !== false) {
            $w = imagesx($srcImg);
            $h = imagesy($srcImg);
            $maxDim = max($w, $h);
            if ($maxDim > 360) {
                $scale = 360 / $maxDim;
                $newW = max(1, (int)round($w * $scale));
                $newH = max(1, (int)round($h * $scale));
                $dstImg = imagecreatetruecolor($newW, $newH);
                imagealphablending($dstImg, false);
                imagesavealpha($dstImg, true);
                $transparent = imagecolorallocatealpha($dstImg, 0, 0, 0, 127);
                imagefilledrectangle($dstImg, 0, 0, $newW, $newH, $transparent);
                imagecopyresampled($dstImg, $srcImg, 0, 0, 0, 0, $newW, $newH, $w, $h);
                $written = imagepng($dstImg, $destPath, 9);
                imagedestroy($dstImg);
            } else {
                // Keep original PNG if already <= 360px, or re-save optimized if huge
                if (strlen($bytes) > 65536) {
                    imagealphablending($srcImg, false);
                    imagesavealpha($srcImg, true);
                    $written = imagepng($srcImg, $destPath, 9);
                } else {
                    $written = file_put_contents($destPath, $bytes) !== false;
                }
            }
            imagedestroy($srcImg);
        }
    }

    if (!$written) {
        if (file_put_contents($destPath, $bytes) === false) {
            fwrite(STDERR, "Failed to write {$destPath}\n");
            exit(1);
        }
    }

    $key = "{$catSlug}/{$lvlSlug}";
    if (!isset($seen[$key])) {
        $seen[$key] = true;
        $count++;
    }
    echo "Extracted [{$currentCategory}] {$level} -> images/badges/{$catSlug}/{$lvlSlug}.png\n";
}

echo "Done. Extracted {$count} unique badge PNGs.\n";
exit($count > 0 ? 0 : 1);
