<?php
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../api/utils.php';
require_once __DIR__ . '/../../api/document_helpers.php';

class SecurityAndSchemaTest extends TestCase {
    public function testSanitizeRichHtmlAllowsQuillFormattingAndStripsDangerousContent(): void {
        $dirty = '<h1 onclick="alert(1)">Title</h1>'
            . '<p class="ql-align-center">Hello <strong>world</strong> &amp; <em>friends</em></p>'
            . '<ul><li>Item 1</li></ul>'
            . '<a href="https://example.com" target="_blank" onmouseover="alert(2)">Link</a>'
            . '<a href="javascript:alert(3)">BadLink</a>'
            . '<img src="uploads/test.png" onerror="alert(4)" alt="Pic">'
            . '<img src="data:text/html,<script>alert(5)</script>">'
            . '<script>alert("xss")</script>'
            . '<iframe src="https://evil.test"></iframe>';

        $clean = sanitizeRichHtml($dirty);

        $this->assertStringContainsString('<h1>Title</h1>', $clean);
        $this->assertStringContainsString('<p class="ql-align-center">Hello <strong>world</strong> &amp; <em>friends</em></p>', $clean);
        $this->assertStringContainsString('<ul><li>Item 1</li></ul>', $clean);
        $this->assertStringContainsString('href="https://example.com"', $clean);
        $this->assertStringContainsString('rel="noopener noreferrer"', $clean);
        $this->assertStringContainsString('<img src="uploads/test.png" alt="Pic">', $clean);

        $this->assertStringNotContainsString('<script', $clean);
        $this->assertStringNotContainsString('<iframe', $clean);
        $this->assertStringNotContainsString('onclick', $clean);
        $this->assertStringNotContainsString('onmouseover', $clean);
        $this->assertStringNotContainsString('onerror', $clean);
        $this->assertStringNotContainsString('javascript:', $clean);
        $this->assertStringNotContainsString('data:text/html', $clean);
    }

    public function testIsSafeRedirectUrlAcceptsOnlyLocalIndexUrls(): void {
        $this->assertTrue(isSafeRedirectUrl('index.php'));
        $this->assertTrue(isSafeRedirectUrl('index.php?page=admin'));
        $this->assertTrue(isSafeRedirectUrl('/index.php?page=documents&d=policy'));

        $this->assertFalse(isSafeRedirectUrl('https://evil.example.com'));
        $this->assertFalse(isSafeRedirectUrl('//evil.example.com/index.php'));
        $this->assertFalse(isSafeRedirectUrl('JavaScript:alert(1)'));
        $this->assertFalse(isSafeRedirectUrl("index.php?page=home\r\nLocation: https://evil.com"));
        $this->assertFalse(isSafeRedirectUrl('other.php'));
        $this->assertFalse(isSafeRedirectUrl(''));
    }

    public function testHasPermissionRejectsDisabledAndPendingUsers(): void {
        $pdo = new PDO('sqlite::memory:');
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->exec("CREATE TABLE roles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL)");
        $pdo->exec("CREATE TABLE permissions (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL)");
        $pdo->exec("CREATE TABLE role_permissions (role_id INTEGER, permission_id INTEGER, PRIMARY KEY (role_id, permission_id))");
        $pdo->exec("CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, display_name TEXT DEFAULT '', status TEXT DEFAULT 'pending', role_id INTEGER DEFAULT NULL)");

        $pdo->exec("INSERT INTO roles (name) VALUES ('Admin'), ('Guest')");
        $pdo->exec("INSERT INTO permissions (name) VALUES ('manage_users'), ('view_home')");
        $pdo->exec("INSERT INTO role_permissions (role_id, permission_id) VALUES (1, 1), (1, 2), (2, 2)");
        $pdo->exec("INSERT INTO users (id, username, password_hash, status, role_id) VALUES (1, 'active_admin', 'x', 'active', 1), (2, 'disabled_admin', 'x', 'disabled', 1), (3, 'pending_admin', 'x', 'pending', 1)");

        $prevSession = $_SESSION ?? [];
        try {
            $_SESSION = ['user_id' => 1];
            $this->assertTrue(hasPermission($pdo, 'manage_users'));

            $_SESSION = ['user_id' => 2];
            $this->assertFalse(hasPermission($pdo, 'manage_users'));

            $_SESSION = ['user_id' => 3];
            $this->assertFalse(hasPermission($pdo, 'manage_users'));

            $_SESSION = [];
            $this->assertTrue(hasPermission($pdo, 'view_home'));
            $this->assertFalse(hasPermission($pdo, 'manage_users'));
        } finally {
            $_SESSION = $prevSession;
        }
    }

    public function testSequentialMigrationsFromV1ToV10HandleMissingTablesAndPermissions(): void {
        $pdo = new PDO('sqlite::memory:');
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

        // Simulate legacy v1 install schema (without ncos, documents, or images.created_at)
        $pdo->exec("CREATE TABLE roles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL)");
        $pdo->exec("CREATE TABLE permissions (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL)");
        $pdo->exec("CREATE TABLE role_permissions (role_id INTEGER, permission_id INTEGER, PRIMARY KEY (role_id, permission_id))");
        $pdo->exec("CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, display_name TEXT DEFAULT '', status TEXT DEFAULT 'pending', role_id INTEGER DEFAULT NULL)");
        $pdo->exec("CREATE TABLE images (id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT UNIQUE NOT NULL, uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP)");
        $pdo->exec("CREATE TABLE settings (`key` TEXT PRIMARY KEY, `value` TEXT NOT NULL)");

        $pdo->exec("INSERT INTO roles (name) VALUES ('Admin'), ('Staff'), ('NCO')");
        $pdo->exec("INSERT INTO permissions (name) VALUES ('edit_programme')");
        $pdo->exec("INSERT INTO role_permissions (role_id, permission_id) VALUES (3, 1)");
        $pdo->exec("INSERT INTO users (username, password_hash, status, role_id) VALUES ('AliceAdmin', 'hash', 'active', 1)");
        $pdo->exec("INSERT INTO settings (`key`, `value`) VALUES ('db_version', '1')");

        $currentVersion = 1;
        if (!defined('IS_DEBUG')) {
            define('IS_DEBUG', true);
        }
        require __DIR__ . '/../../api/update.php';

        $this->assertSame(12, $currentVersion);
        $this->assertSame('12', $pdo->query("SELECT value FROM settings WHERE key = 'db_version'")->fetchColumn());

        foreach (['map_locations', 'org_charts', 'flights', 'flight_members'] as $tbl) {
            $tblName = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='{$tbl}'")->fetchColumn();
            $this->assertSame($tbl, $tblName);
        }

        $sqnInfoGranted = $pdo->query("
            SELECT COUNT(*) FROM role_permissions rp
            JOIN roles r ON r.id = rp.role_id
            JOIN permissions p ON p.id = rp.permission_id
            WHERE p.name = 'edit_squadron_info' AND r.name IN ('Admin', 'Staff')
        ")->fetchColumn();
        $this->assertEquals(2, $sqnInfoGranted);

        $flightsGranted = $pdo->query("
            SELECT COUNT(*) FROM role_permissions rp
            JOIN roles r ON r.id = rp.role_id
            JOIN permissions p ON p.id = rp.permission_id
            WHERE p.name = 'edit_flights' AND r.name IN ('Admin', 'Staff', 'NCO')
        ")->fetchColumn();
        $this->assertEquals(3, $flightsGranted);

        $lastUpdated = $pdo->query("SELECT value FROM settings WHERE key = 'displayboard_last_updated'")->fetchColumn();
        $this->assertNotFalse($lastUpdated);
        $this->assertTrue(is_numeric($lastUpdated) && (int)$lastUpdated > 0);

        $kioskTable = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='kiosk_pairing_tokens'")->fetchColumn();
        $this->assertSame('kiosk_pairing_tokens', $kioskTable);

        $awardsTable = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='awards'")->fetchColumn();
        $this->assertSame('awards', $awardsTable);

        $editAwardsGranted = $pdo->query("
            SELECT COUNT(*) FROM role_permissions rp
            JOIN roles r ON r.id = rp.role_id
            JOIN permissions p ON p.id = rp.permission_id
            WHERE p.name = 'edit_awards' AND r.name IN ('Admin', 'Staff')
        ")->fetchColumn();
        $this->assertEquals(2, $editAwardsGranted);

        $editAwardsNco = $pdo->query("
            SELECT COUNT(*) FROM role_permissions rp
            JOIN roles r ON r.id = rp.role_id
            JOIN permissions p ON p.id = rp.permission_id
            WHERE p.name = 'edit_awards' AND r.name = 'NCO'
        ")->fetchColumn();
        $this->assertEquals(0, $editAwardsNco);

        // Verify v4 created ncos with sort_order, v6 lowercased username, v7 created documents.access_roles, images.created_at, and edit_home
        $ncoCols = array_column($pdo->query("PRAGMA table_info(ncos)")->fetchAll(PDO::FETCH_ASSOC), 'name');
        $this->assertContains('sort_order', $ncoCols);

        $docCols = array_column($pdo->query("PRAGMA table_info(documents)")->fetchAll(PDO::FETCH_ASSOC), 'name');
        $this->assertContains('access_roles', $docCols);

        $imgCols = array_column($pdo->query("PRAGMA table_info(images)")->fetchAll(PDO::FETCH_ASSOC), 'name');
        $this->assertContains('created_at', $imgCols);

        $this->assertSame('aliceadmin', $pdo->query("SELECT username FROM users")->fetchColumn());

        $editHomeGranted = $pdo->query("
            SELECT COUNT(*) FROM role_permissions rp
            JOIN roles r ON r.id = rp.role_id
            JOIN permissions p ON p.id = rp.permission_id
            WHERE p.name = 'edit_home' AND r.name IN ('Admin', 'Staff')
        ")->fetchColumn();
        $this->assertEquals(2, $editHomeGranted);

        // Verify v8 added set_kiosk for Admin and Staff only
        $setKioskGranted = $pdo->query("
            SELECT COUNT(*) FROM role_permissions rp
            JOIN roles r ON r.id = rp.role_id
            JOIN permissions p ON p.id = rp.permission_id
            WHERE p.name = 'set_kiosk' AND r.name IN ('Admin', 'Staff')
        ")->fetchColumn();
        $this->assertEquals(2, $setKioskGranted);

        $setKioskNco = $pdo->query("
            SELECT COUNT(*) FROM role_permissions rp
            JOIN roles r ON r.id = rp.role_id
            JOIN permissions p ON p.id = rp.permission_id
            WHERE p.name = 'set_kiosk' AND r.name = 'NCO'
        ")->fetchColumn();
        $this->assertEquals(0, $setKioskNco);
    }

    public function testFreshInitDbSeedsSetKioskForAdminAndStaffOnly(): void {
        $tmpDir = sys_get_temp_dir() . '/sqn_init_test_' . bin2hex(random_bytes(4));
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
            $cmd = escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($runnerPath) . ' 2>&1';
            $output = [];
            $exitCode = 0;
            exec($cmd, $output, $exitCode);
            $this->assertSame(0, $exitCode, "init_db failed: " . implode("\n", $output));

            $pdo = new PDO('sqlite:' . $dbPath);
            $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

            $rolesWithSetKiosk = $pdo->query("
                SELECT r.name FROM roles r
                JOIN role_permissions rp ON rp.role_id = r.id
                JOIN permissions p ON p.id = rp.permission_id
                WHERE p.name = 'set_kiosk'
                ORDER BY r.name ASC
            ")->fetchAll(PDO::FETCH_COLUMN);

            $this->assertSame(['Admin', 'Staff'], $rolesWithSetKiosk);

            $kioskTable = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='kiosk_pairing_tokens'")->fetchColumn();
            $this->assertSame('kiosk_pairing_tokens', $kioskTable);

            $awardsTable = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='awards'")->fetchColumn();
            $this->assertSame('awards', $awardsTable);

            $rolesWithEditAwards = $pdo->query("
                SELECT r.name FROM roles r
                JOIN role_permissions rp ON rp.role_id = r.id
                JOIN permissions p ON p.id = rp.permission_id
                WHERE p.name = 'edit_awards'
                ORDER BY r.name ASC
            ")->fetchAll(PDO::FETCH_COLUMN);
            $this->assertSame(['Admin', 'Staff'], $rolesWithEditAwards);

            $lastUpdated = $pdo->query("SELECT value FROM settings WHERE key = 'displayboard_last_updated'")->fetchColumn();
            $this->assertNotFalse($lastUpdated);
            $this->assertTrue(is_numeric($lastUpdated) && (int)$lastUpdated > 0);
        } finally {
            $pdo = null;
            gc_collect_cycles();
            $iterator = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($tmpDir, RecursiveDirectoryIterator::SKIP_DOTS),
                RecursiveIteratorIterator::CHILD_FIRST
            );
            foreach ($iterator as $item) {
                $item->isDir() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
            }
            @rmdir($tmpDir);
        }
    }

    public function testDocumentAccessRolesResolutionAndSanitization(): void {
        $sanitized = sanitizeDocumentAccessRoles([
            'guest' => 'hidden',
            '2' => 'edit',
            '3' => 'invalid',
            '../bad' => 'edit',
        ]);
        $this->assertSame(['guest' => 'hidden', '2' => 'edit'], $sanitized);

        // Guest hidden
        $this->assertSame('hidden', resolveDocumentAccess($sanitized, null, null, false));
        // Guest default is view and cannot escalate to edit
        $this->assertSame('view', resolveDocumentAccess(['guest' => 'edit'], null, null, false));
        // Staff defaults to edit, NCO defaults to view unless overridden
        $this->assertSame('edit', resolveDocumentAccess([], 2, 'Staff', false));
        $this->assertSame('view', resolveDocumentAccess([], 3, 'NCO', false));
        $this->assertSame('edit', resolveDocumentAccess(['3' => 'edit'], 3, 'NCO', false));
        // manage_settings always overrides to edit
        $this->assertSame('edit', resolveDocumentAccess(['4' => 'hidden'], 4, 'Custom', true));
    }

    public function testIsKioskModeRequest(): void {
        $prevGet = $_GET ?? [];
        try {
            $_GET = [];
            $this->assertFalse(isKioskModeRequest());

            foreach (['', '1', 'true', 'yes', 'on'] as $truthy) {
                $_GET = ['kiosk' => $truthy];
                $this->assertTrue(isKioskModeRequest(), "Expected true for kiosk='{$truthy}'");
            }

            foreach (['0', 'false', 'FALSE', 'off', 'no'] as $falsy) {
                $_GET = ['kiosk' => $falsy];
                $this->assertFalse(isKioskModeRequest(), "Expected false for kiosk='{$falsy}'");
            }
        } finally {
            $_GET = $prevGet;
        }
    }

    public function testValidateImageFileAcceptsValidPngAndRejectsSpoofedFiles(): void {
        $tmpDir = sys_get_temp_dir() . '/sqn_img_test_' . bin2hex(random_bytes(4));
        mkdir($tmpDir, 0755, true);

        $validPng = $tmpDir . '/valid.png';
        $spoofedPng = $tmpDir . '/spoofed.png';
        $emptyPng = $tmpDir . '/empty.png';

        try {
            $pngBytes = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
            file_put_contents($validPng, $pngBytes);
            file_put_contents($spoofedPng, '<?php echo "not an image"; ?>');
            file_put_contents($emptyPng, '');

            $this->assertSame('png', validateImageFile($validPng, strlen($pngBytes)));
            $this->assertNull(validateImageFile($validPng, strlen($pngBytes), 10));
            $this->assertNull(validateImageFile($spoofedPng, filesize($spoofedPng)));
            $this->assertNull(validateImageFile($emptyPng, 0));
            $this->assertNull(validateImageFile($tmpDir . '/missing.png', 100));
        } finally {
            foreach ([$validPng, $spoofedPng, $emptyPng] as $f) {
                if (file_exists($f)) {
                    @unlink($f);
                }
            }
            @rmdir($tmpDir);
        }
    }

    public function testDisplayboardLastUpdatedHelpersEnforceMonotonicity(): void {
        $pdo = new PDO('sqlite::memory:');
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

        // Missing settings table safely yields 0
        $this->assertSame(0, getDisplayboardLastUpdated($pdo));

        $pdo->exec("CREATE TABLE settings (`key` TEXT PRIMARY KEY, `value` TEXT NOT NULL)");
        $this->assertSame(0, getDisplayboardLastUpdated($pdo));

        $first = touchDisplayboardLastUpdated($pdo, 1700000000000);
        $this->assertSame(1700000000000, $first);
        $this->assertSame(1700000000000, getDisplayboardLastUpdated($pdo));

        // Passing the exact same millisecond timestamp still strictly increments
        $second = touchDisplayboardLastUpdated($pdo, 1700000000000);
        $this->assertSame(1700000000001, $second);
        $this->assertSame(1700000000001, getDisplayboardLastUpdated($pdo));

        // Older clock reading never moves timestamp backwards
        $third = touchDisplayboardLastUpdated($pdo, 1600000000000);
        $this->assertSame(1700000000002, $third);
    }

    public function testGetDisplayboardAssetVersionChangesWhenTrackedFileChanges(): void {
        $tmpDir = sys_get_temp_dir() . '/sqn_asset_ver_' . bin2hex(random_bytes(4));
        mkdir($tmpDir . '/js', 0755, true);

        try {
            file_put_contents($tmpDir . '/VERSION', "1.2.0\n");
            file_put_contents($tmpDir . '/js/display-board.js', "console.log('v1');\n");

            $initial = getDisplayboardAssetVersion($tmpDir);
            $this->assertMatchesRegularExpression('/^[a-f0-9]{12}$/', $initial);
            $this->assertSame($initial, getDisplayboardAssetVersion($tmpDir));

            // Updating tracked JS file changes fingerprint
            file_put_contents($tmpDir . '/js/display-board.js', "console.log('v2-updated');\n");
            $afterJsChange = getDisplayboardAssetVersion($tmpDir);
            $this->assertMatchesRegularExpression('/^[a-f0-9]{12}$/', $afterJsChange);
            $this->assertNotSame($initial, $afterJsChange);

            // Updating VERSION changes fingerprint
            file_put_contents($tmpDir . '/VERSION', "1.3.0\n");
            $afterVersionChange = getDisplayboardAssetVersion($tmpDir);
            $this->assertNotSame($afterJsChange, $afterVersionChange);
        } finally {
            $iterator = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($tmpDir, RecursiveDirectoryIterator::SKIP_DOTS),
                RecursiveIteratorIterator::CHILD_FIRST
            );
            foreach ($iterator as $item) {
                $item->isDir() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
            }
            @rmdir($tmpDir);
        }
    }
}
