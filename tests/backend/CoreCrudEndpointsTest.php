<?php
use PHPUnit\Framework\TestCase;

/**
 * Isolated integration tests against real api/*.php endpoints via PHP CLI subprocesses
 * using a temporary SQLite database and session directory.
 */
class CoreCrudEndpointsTest extends TestCase {
    private string $tmpDir;
    private string $dbPath;
    private string $apiDir;
    private string $csrfToken = 'test_csrf_token_0123456789abcdef0123456789abcdef0123456789abcdef';

    protected function setUp(): void {
        $this->tmpDir = sys_get_temp_dir() . '/sqn_crud_test_' . bin2hex(random_bytes(4));
        mkdir($this->tmpDir . '/sessions', 0755, true);
        $this->dbPath = $this->tmpDir . '/test.sqlite';
        $this->apiDir = realpath(__DIR__ . '/../../api');

        $initRunner = $this->tmpDir . '/init.php';
        file_put_contents($initRunner, sprintf(
            "<?php\n\$data_dir = %s;\n\$db_file = %s;\ndefine('IN_INSTALLER', true);\nrequire %s;\n",
            var_export($this->tmpDir, true),
            var_export($this->dbPath, true),
            var_export($this->apiDir . '/init_db.php', true)
        ));
        exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($initRunner) . ' 2>&1', $out, $code);
        $this->assertSame(0, $code, 'Failed to initialize test DB: ' . implode("\n", $out));
    }

    protected function tearDown(): void {
        $it = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($this->tmpDir, RecursiveDirectoryIterator::SKIP_DOTS),
            RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($it as $item) {
            $item->isDir() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
        }
        @rmdir($this->tmpDir);
    }

    private function callEndpoint(string $endpointFile, string $method, array $query = [], ?array $body = null, ?int $userId = 1, ?string $csrfHeader = null): array {
        $runner = $this->tmpDir . '/req_' . bin2hex(random_bytes(3)) . '.php';
        $bodyJson = $body !== null ? json_encode($body) : '';
        $csrfValue = $csrfHeader === null ? $this->csrfToken : $csrfHeader;

        $script = sprintf(
            <<<'PHP'
<?php
$data_dir = %s;
$db_file = %s;
$_SERVER['REQUEST_METHOD'] = %s;
$_SERVER['SCRIPT_NAME'] = '/api/' . %s;
$_SERVER['REQUEST_URI'] = '/api/' . %s;
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
$_GET = %s;
if (%s !== '') {
    $_SERVER['HTTP_X_CSRF_TOKEN'] = %s;
}
session_save_path($data_dir . '/sessions');
session_id('testsessionfixed');
session_start();
$_SESSION = %s;
$_SESSION['db_version_checked'] = 12;
if (%s !== null) {
    $_SESSION['user_id'] = %s;
}
session_write_close();
session_id('testsessionfixed');
chdir(%s);
register_shutdown_function(function () {
    echo "\n__HTTP_CODE__:" . http_response_code();
});
require %s;
PHP,
            var_export($this->tmpDir, true),
            var_export($this->dbPath, true),
            var_export(strtoupper($method), true),
            var_export($endpointFile, true),
            var_export($endpointFile, true),
            var_export($query, true),
            var_export($csrfValue, true),
            var_export($csrfValue, true),
            var_export(['csrf_token' => $this->csrfToken], true),
            var_export($userId, true),
            var_export($userId, true),
            var_export($this->apiDir, true),
            var_export($this->apiDir . '/' . $endpointFile, true)
        );

        // When testing JSON body endpoints, inject php://input replacement via stream wrapper if body is provided
        if ($body !== null) {
            $script = str_replace(
                "require " . var_export($this->apiDir . '/' . $endpointFile, true) . ";",
                "class TestInputStream { public \$context; private \$pos = 0; public static string \$data = ''; "
                . "public function stream_open(\$p, \$m, \$o, &\$op) { \$this->pos = 0; return true; } "
                . "public function stream_read(\$c) { \$r = substr(self::\$data, \$this->pos, \$c); \$this->pos += strlen(\$r); return \$r; } "
                . "public function stream_eof() { return \$this->pos >= strlen(self::\$data); } "
                . "public function stream_stat() { return []; } }\n"
                . "TestInputStream::\$data = " . var_export($bodyJson, true) . ";\n"
                . "stream_wrapper_unregister('php');\n"
                . "stream_wrapper_register('php', 'TestInputStream');\n"
                . "require " . var_export($this->apiDir . '/' . $endpointFile, true) . ";",
                $script
            );
        }

        file_put_contents($runner, $script);
        $raw = (string)shell_exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($runner) . ' 2>&1');
        @unlink($runner);

        $httpCode = 200;
        if (preg_match('/__HTTP_CODE__:(\d*)\s*$/', $raw, $m)) {
            $httpCode = $m[1] !== '' ? (int)$m[1] : 200;
            $raw = trim(substr($raw, 0, -strlen($m[0])));
        }
        $decoded = json_decode($raw, true);
        return ['status' => $httpCode, 'body' => $decoded, 'raw' => $raw];
    }

    public function testImagesEndpointEnforcesPostAndCsrf(): void {
        $getRegen = $this->callEndpoint('images.php', 'GET', ['action' => 'regenerate_all']);
        $this->assertSame(405, $getRegen['status'], $getRegen['raw']);
        $this->assertFalse($getRegen['body']['success']);

        $getFocus = $this->callEndpoint('images.php', 'GET', ['action' => 'set_focus', 'id' => 1]);
        $this->assertSame(405, $getFocus['status'], $getFocus['raw']);

        $badCsrf = $this->callEndpoint('images.php', 'POST', ['action' => 'regenerate_all'], [], 1, '');
        $this->assertSame(403, $badCsrf['status'], $badCsrf['raw']);
        $this->assertStringContainsString('CSRF', $badCsrf['body']['error']);
    }

    public function testSlidesEndpointFullCrudLifecycle(): void {
        $setRes = $this->callEndpoint('slides.php', 'POST', ['action' => 'create_set'], ['name' => 'Test Deck', 'icon' => 'star']);
        $this->assertSame(200, $setRes['status'], $setRes['raw']);
        $setId = (int)$setRes['body']['data']['id'];
        $this->assertGreaterThan(0, $setId);

        $slide1 = $this->callEndpoint('slides.php', 'POST', ['action' => 'create_slide'], [
            'slide_set_id' => $setId,
            'type' => 'text',
            'title' => 'First Slide',
            'body' => '<p>Hello</p><script>alert(1)</script>'
        ]);
        $this->assertSame(200, $slide1['status'], $slide1['raw']);
        $s1Id = (int)$slide1['body']['data']['id'];

        $slide2 = $this->callEndpoint('slides.php', 'POST', ['action' => 'create_slide'], [
            'slide_set_id' => $setId,
            'type' => 'text',
            'title' => 'Second Slide',
            'body' => '<p>World</p>'
        ]);
        $s2Id = (int)$slide2['body']['data']['id'];

        // Verify XSS stripped on create
        $listed = $this->callEndpoint('slides.php', 'GET', ['action' => 'list_slides', 'set_id' => $setId]);
        $this->assertCount(2, $listed['body']['data']['slides']);
        $s1Content = json_decode($listed['body']['data']['slides'][0]['content'], true);
        $this->assertStringNotContainsString('<script', $s1Content['body']);

        // Reorder and confirm
        $reordered = $this->callEndpoint('slides.php', 'POST', ['action' => 'reorder_slides'], ['ordered_ids' => [$s2Id, $s1Id]]);
        $this->assertSame(200, $reordered['status'], $reordered['raw']);
        $listed2 = $this->callEndpoint('slides.php', 'GET', ['action' => 'list_slides', 'set_id' => $setId]);
        $this->assertSame($s2Id, (int)$listed2['body']['data']['slides'][0]['id']);

        // Delete slide
        $del = $this->callEndpoint('slides.php', 'DELETE', ['action' => 'delete_slide', 'id' => $s1Id]);
        $this->assertSame(200, $del['status'], $del['raw']);
        $listed3 = $this->callEndpoint('slides.php', 'GET', ['action' => 'list_slides', 'set_id' => $setId]);
        $this->assertCount(1, $listed3['body']['data']['slides']);
    }

    public function testDocumentsSlugCollisionAndVersionHistory(): void {
        $doc1 = $this->callEndpoint('documents.php', 'POST', [], [
            'title' => 'Safety Policy',
            'content' => '<p>Initial</p>',
            'summary' => 'Created'
        ]);
        $this->assertSame(200, $doc1['status'], $doc1['raw']);
        $this->assertSame('safety-policy', $doc1['body']['data']['slug']);

        $doc2 = $this->callEndpoint('documents.php', 'POST', [], [
            'title' => 'Safety Policy',
            'content' => '<p>Duplicate</p>'
        ]);
        $this->assertSame('safety-policy-1', $doc2['body']['data']['slug']);

        $updated = $this->callEndpoint('documents.php', 'PUT', [], [
            'id' => $doc1['body']['data']['id'],
            'title' => 'Safety Policy',
            'content' => '<p>Updated</p>',
            'issue_number' => '1.1',
            'summary' => 'Clarified wording'
        ]);
        $this->assertSame(200, $updated['status'], $updated['raw']);

        $fetched = $this->callEndpoint('documents.php', 'GET', ['slug' => 'safety-policy']);
        $this->assertSame('1.1', $fetched['body']['data']['issue_number']);
        $this->assertCount(2, $fetched['body']['data']['history']);

        $del = $this->callEndpoint('documents.php', 'DELETE', [], ['id' => $doc2['body']['data']['id']]);
        $this->assertSame(200, $del['status'], $del['raw']);
    }

    public function testUsersEndpointProtectsLastActiveAdmin(): void {
        // Default seeded admin (id=1) cannot be disabled, demoted, or deleted
        $disable = $this->callEndpoint('users.php', 'POST', ['action' => 'update_status'], ['user_id' => 1, 'status' => 'disabled']);
        $this->assertSame(400, $disable['status'], $disable['raw']);
        $this->assertStringContainsString('last active Admin', $disable['body']['error']);

        $demote = $this->callEndpoint('users.php', 'POST', ['action' => 'update_role'], ['user_id' => 1, 'role_id' => 2]);
        $this->assertSame(400, $demote['status'], $demote['raw']);

        $delete = $this->callEndpoint('users.php', 'POST', ['action' => 'delete_user'], ['user_id' => 1]);
        $this->assertSame(400, $delete['status'], $delete['raw']);

        // Adding a new user succeeds
        $add = $this->callEndpoint('users.php', 'POST', ['action' => 'add_user'], [
            'username' => 'StaffUser',
            'display_name' => 'Staff One',
            'password' => 'Secret123!',
            'role_id' => 2
        ]);
        $this->assertSame(200, $add['status'], $add['raw']);
    }
}
