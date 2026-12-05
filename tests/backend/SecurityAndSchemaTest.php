<?php
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../api/utils.php';
require_once __DIR__ . '/../../api/document_helpers.php';
require_once __DIR__ . '/../../api/kiosk_pairing_helpers.php';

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

    public function testSequentialMigrationsFromV1ToV9HandleMissingTablesAndPermissions(): void {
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

        $this->assertSame(9, $currentVersion);
        $this->assertSame('9', $pdo->query("SELECT value FROM settings WHERE key = 'db_version'")->fetchColumn());

        $kioskTable = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='kiosk_pairing_tokens'")->fetchColumn();
        $this->assertSame('kiosk_pairing_tokens', $kioskTable);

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

    public function testKioskPairingTokenLifecycle(): void {
        $pdo = new PDO('sqlite::memory:');
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->exec("CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL)");
        $pdo->exec("INSERT INTO users (id, username) VALUES (1, 'staff_user')");
        $pdo->exec("CREATE TABLE kiosk_pairing_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            token_hash TEXT UNIQUE NOT NULL,
            action TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            approved_by INTEGER DEFAULT NULL,
            created_at INTEGER NOT NULL,
            expires_at INTEGER NOT NULL,
            FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
        )");

        $threwInvalidAction = false;
        try {
            createKioskPairingToken($pdo, 'invalid_action', 1000);
        } catch (\InvalidArgumentException $e) {
            $threwInvalidAction = true;
        }
        $this->assertTrue($threwInvalidAction);

        // Create -> inspect -> poll(pending) -> approve -> poll(approved once, then consumed)
        $created = createKioskPairingToken($pdo, 'enable', 1000, 300);
        $token = $created['token'];
        $this->assertTrue(isValidKioskPairingTokenFormat($token));
        $this->assertSame('enable', $created['action']);

        $storedHash = $pdo->query("SELECT token_hash FROM kiosk_pairing_tokens")->fetchColumn();
        $this->assertSame(hashKioskPairingToken($token), $storedHash);
        $this->assertNotSame($token, $storedHash);

        $inspected = inspectKioskPairingToken($pdo, $token, 1010);
        $this->assertSame('pending', $inspected['status']);
        $this->assertSame('enable', $inspected['action']);

        $firstPoll = pollKioskPairingToken($pdo, $token, 1020);
        $this->assertSame('pending', $firstPoll['status']);

        $approve = approveKioskPairingToken($pdo, $token, 1, 1030);
        $this->assertTrue($approve['ok']);
        $this->assertSame('enable', $approve['action']);

        $secondApprove = approveKioskPairingToken($pdo, $token, 1, 1035);
        $this->assertFalse($secondApprove['ok']);
        $this->assertSame('already_used', $secondApprove['reason']);

        $approvedPoll = pollKioskPairingToken($pdo, $token, 1040);
        $this->assertSame('approved', $approvedPoll['status']);
        $this->assertSame('enable', $approvedPoll['action']);

        $replayPoll = pollKioskPairingToken($pdo, $token, 1045);
        $this->assertSame('consumed', $replayPoll['status']);

        // Expiry handling
        $expToken = createKioskPairingToken($pdo, 'disable', 2000, 60)['token'];
        $this->assertSame('expired', inspectKioskPairingToken($pdo, $expToken, 2061)['status']);
        $this->assertSame('expired', pollKioskPairingToken($pdo, $expToken, 2061)['status']);
        $expApprove = approveKioskPairingToken($pdo, $expToken, 1, 2061);
        $this->assertFalse($expApprove['ok']);
        $this->assertSame('expired', $expApprove['reason']);

        // Cancellation handling
        $cancelToken = createKioskPairingToken($pdo, 'enable', 3000, 300)['token'];
        $this->assertTrue(cancelKioskPairingToken($pdo, $cancelToken));
        $this->assertFalse(cancelKioskPairingToken($pdo, $cancelToken));
        $this->assertSame('cancelled', pollKioskPairingToken($pdo, $cancelToken, 3010)['status']);
        $this->assertSame('already_used', approveKioskPairingToken($pdo, $cancelToken, 1, 3010)['reason']);
    }
}
