<?php
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../api/utils.php';

class ApiSecurityAndEndpointsTest extends TestCase {
    public function testCsrfTokenGenerationVerificationAndRotation(): void {
        $prevSession = $_SESSION ?? [];
        try {
            $_SESSION = [];
            $tok1 = getCsrfToken();
            $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', $tok1);
            $this->assertSame($tok1, getCsrfToken());

            $this->assertTrue(verifyCsrfToken($tok1));
            $this->assertFalse(verifyCsrfToken(''));
            $this->assertFalse(verifyCsrfToken(null));
            $this->assertFalse(verifyCsrfToken(str_repeat('a', 64)));

            $tok2 = regenerateCsrfToken();
            $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', $tok2);
            $this->assertNotSame($tok1, $tok2);
            $this->assertFalse(verifyCsrfToken($tok1));
            $this->assertTrue(verifyCsrfToken($tok2));
        } finally {
            $_SESSION = $prevSession;
        }
    }

    public function testCheckRateLimitAllowsUpToThresholdAndBlocksOverflow(): void {
        $tmpDir = sys_get_temp_dir() . '/sqn_rl_test_' . bin2hex(random_bytes(4));
        mkdir($tmpDir, 0755, true);

        try {
            $bucket = 'login:127.0.0.1:tester';
            $this->assertTrue(checkRateLimit($bucket, 3, 60, $tmpDir));
            $this->assertTrue(checkRateLimit($bucket, 3, 60, $tmpDir));
            $this->assertTrue(checkRateLimit($bucket, 3, 60, $tmpDir));
            $this->assertFalse(checkRateLimit($bucket, 3, 60, $tmpDir));

            // Distinct bucket remains unaffected
            $this->assertTrue(checkRateLimit('login:127.0.0.1:other', 3, 60, $tmpDir));

            // Expired timestamps should free capacity
            $file = $tmpDir . '/' . hash('sha256', $bucket) . '.json';
            file_put_contents($file, json_encode([time() - 120, time() - 100, time() - 90]));
            $this->assertTrue(checkRateLimit($bucket, 3, 60, $tmpDir));
        } finally {
            foreach (glob($tmpDir . '/*') ?: [] as $f) {
                @unlink($f);
            }
            @rmdir($tmpDir);
        }
    }

    public function testDropAllSqliteTablesAndForeignKeyCascades(): void {
        $tmpDir = sys_get_temp_dir() . '/sqn_drop_test_' . bin2hex(random_bytes(4));
        mkdir($tmpDir, 0755, true);
        $dbPath = $tmpDir . '/test.sqlite';
        $runnerPath = $tmpDir . '/run_init.php';
        $initScript = realpath(__DIR__ . '/../../api/init_db.php');

        try {
            $script = sprintf(
                "<?php\n\$data_dir = %s;\n\$db_file = %s;\ndefine('IN_INSTALLER', true);\nrequire %s;\n",
                var_export($tmpDir, true),
                var_export($dbPath, true),
                var_export($initScript, true)
            );
            file_put_contents($runnerPath, $script);
            $out = [];
            $code = 0;
            exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($runnerPath) . ' 2>&1', $out, $code);
            $this->assertSame(0, $code, implode("\n", $out));

            $pdo = new PDO('sqlite:' . $dbPath);
            $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
            $pdo->exec('PRAGMA foreign_keys = ON');

            // Verify ON DELETE CASCADE works across flights -> flight_members and slide_sets -> slides
            $pdo->exec("INSERT INTO flights (id, name, position) VALUES (1, 'Alpha', 'left')");
            $pdo->exec("INSERT INTO flight_members (flight_id, member_type, rank, display_name) VALUES (1, 'cadet', 'Cdt', 'A. Test')");
            $this->assertSame(1, (int)$pdo->query("SELECT COUNT(*) FROM flight_members")->fetchColumn());
            $pdo->exec("DELETE FROM flights WHERE id = 1");
            $this->assertSame(0, (int)$pdo->query("SELECT COUNT(*) FROM flight_members")->fetchColumn());

            $pdo->exec("INSERT INTO slide_sets (id, name) VALUES (1, 'Main')");
            $pdo->exec("INSERT INTO slides (slide_set_id, type, content) VALUES (1, 'text', '{}')");
            $this->assertSame(1, (int)$pdo->query("SELECT COUNT(*) FROM slides")->fetchColumn());
            $pdo->exec("DELETE FROM slide_sets WHERE id = 1");
            $this->assertSame(0, (int)$pdo->query("SELECT COUNT(*) FROM slides")->fetchColumn());

            // Verify dropAllSqliteTables removes EVERY schema table including v9-v12 tables
            $dropped = dropAllSqliteTables($pdo);
            foreach (['kiosk_pairing_tokens', 'awards', 'map_locations', 'org_charts', 'flights', 'flight_members', 'slides', 'users', 'settings'] as $expected) {
                $this->assertContains($expected, $dropped);
            }

            $remaining = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")->fetchAll(PDO::FETCH_COLUMN);
            $this->assertSame([], $remaining);
        } finally {
            $pdo = null;
            gc_collect_cycles();
            $it = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($tmpDir, RecursiveDirectoryIterator::SKIP_DOTS),
                RecursiveIteratorIterator::CHILD_FIRST
            );
            foreach ($it as $item) {
                $item->isDir() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
            }
            @rmdir($tmpDir);
        }
    }

    public function testInjectFocusCoordinatesBatchesImageLookups(): void {
        $pdo = new PDO('sqlite::memory:');
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->exec("CREATE TABLE images (id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT UNIQUE NOT NULL, focus_x INTEGER DEFAULT 50, focus_y INTEGER DEFAULT 50)");
        $pdo->exec("INSERT INTO images (filename, focus_x, focus_y) VALUES ('hero.jpg', 25, 75), ('award.png', 80, 20)");

        // Define injectFocusCoordinates by reading only the function or running in isolated helper test
        $code = <<<'PHP'
<?php
$source = file_get_contents($argv[1]);
preg_match('/function injectFocusCoordinates\(.*?\n\}/s', $source, $m);
eval($m[0]);
$pdo = new PDO('sqlite::memory:');
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->exec("CREATE TABLE images (id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT UNIQUE NOT NULL, focus_x INTEGER DEFAULT 50, focus_y INTEGER DEFAULT 50)");
$pdo->exec("INSERT INTO images (filename, focus_x, focus_y) VALUES ('hero.jpg', 25, 75), ('award.png', 80, 20)");
$slides = [
    ['type' => 'image', 'content' => json_encode(['imageUrl' => 'uploads/hero.jpg', 'title' => 'Hero'])],
    ['type' => 'awards', 'content' => json_encode(['imageUrl' => 'uploads/award.png', 'title' => 'Award'])],
    ['type' => 'image', 'content' => json_encode(['imageUrl' => 'uploads/missing.jpg', 'title' => 'Missing'])],
    ['type' => 'text', 'content' => json_encode(['title' => 'Text Only', 'body' => 'Hello'])],
];
injectFocusCoordinates($pdo, $slides);
echo json_encode($slides);
PHP;
        $tmpScript = tempnam(sys_get_temp_dir(), 'sqn_focus_');
        file_put_contents($tmpScript, $code);
        try {
            $slidesFile = realpath(__DIR__ . '/../../api/slides.php');
            $raw = shell_exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($tmpScript) . ' ' . escapeshellarg($slidesFile));
            $result = json_decode((string)$raw, true);
            $this->assertIsArray($result);

            $hero = json_decode($result[0]['content'], true);
            $award = json_decode($result[1]['content'], true);
            $missing = json_decode($result[2]['content'], true);
            $text = json_decode($result[3]['content'], true);

            $this->assertSame(25, $hero['focusX']);
            $this->assertSame(75, $hero['focusY']);
            $this->assertSame(80, $award['focusX']);
            $this->assertSame(20, $award['focusY']);
            $this->assertArrayNotHasKey('focusX', $missing);
            $this->assertSame('Text Only', $text['title']);
        } finally {
            @unlink($tmpScript);
        }
    }

    public function testGetDisplayboardAssetVersionTracksDynamicSubdirsAndAwardsFiles(): void {
        $tmpDir = sys_get_temp_dir() . '/sqn_av_dyn_' . bin2hex(random_bytes(4));
        mkdir($tmpDir . '/js/utils', 0755, true);
        mkdir($tmpDir . '/js/displayboard/slides', 0755, true);
        mkdir($tmpDir . '/css/pages', 0755, true);

        try {
            file_put_contents($tmpDir . '/VERSION', "1.6.0\n");
            file_put_contents($tmpDir . '/js/utils/awards-slides.js', "export const a = 1;\n");
            file_put_contents($tmpDir . '/js/displayboard/slides/map-slide.js', "export const m = 1;\n");
            file_put_contents($tmpDir . '/css/pages/displayboard-awards.css', ".a { color: red; }\n");

            $v1 = getDisplayboardAssetVersion($tmpDir);

            file_put_contents($tmpDir . '/js/utils/awards-slides.js', "export const a = 22;\n");
            $v2 = getDisplayboardAssetVersion($tmpDir);
            $this->assertNotSame($v1, $v2);

            file_put_contents($tmpDir . '/js/displayboard/slides/map-slide.js', "export const m = 333;\n");
            $v3 = getDisplayboardAssetVersion($tmpDir);
            $this->assertNotSame($v2, $v3);

            file_put_contents($tmpDir . '/css/pages/displayboard-awards.css', ".a { color: blue; padding: 1px; }\n");
            $v4 = getDisplayboardAssetVersion($tmpDir);
            $this->assertNotSame($v3, $v4);
        } finally {
            $it = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($tmpDir, RecursiveDirectoryIterator::SKIP_DOTS),
                RecursiveIteratorIterator::CHILD_FIRST
            );
            foreach ($it as $item) {
                $item->isDir() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
            }
            @rmdir($tmpDir);
        }
    }
}
