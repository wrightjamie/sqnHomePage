<?php

use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../api/utils.php';
require_once __DIR__ . '/../../api/awards_helpers.php';
require_once __DIR__ . '/../../api/squadron_helpers.php';
require_once __DIR__ . '/../../api/data_transfer_helpers.php';

class DataTransferTest extends TestCase {
    private function createTestPdo(): PDO {
        $pdo = new PDO('sqlite::memory:');
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->exec('PRAGMA foreign_keys = ON');

        $pdo->exec("CREATE TABLE settings (`key` TEXT PRIMARY KEY, `value` TEXT NOT NULL)");
        $pdo->exec("CREATE TABLE ncos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            rank TEXT NOT NULL,
            sort_order INTEGER DEFAULT 0
        )");
        $pdo->exec("CREATE TABLE map_locations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            short_label TEXT DEFAULT '',
            category TEXT NOT NULL DEFAULT 'Squadron',
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            logo_url TEXT DEFAULT '',
            is_home INTEGER NOT NULL DEFAULT 0,
            description TEXT DEFAULT '',
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        $pdo->exec("CREATE TABLE org_charts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            subtitle TEXT DEFAULT '',
            tiers_json TEXT NOT NULL DEFAULT '[]',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        $pdo->exec("CREATE TABLE flights (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            position TEXT NOT NULL DEFAULT 'left',
            accent_color TEXT DEFAULT '',
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        $pdo->exec("CREATE TABLE flight_members (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            flight_id INTEGER NOT NULL,
            member_type TEXT NOT NULL DEFAULT 'cadet',
            rank TEXT NOT NULL DEFAULT 'Cdt',
            display_name TEXT NOT NULL,
            role_label TEXT DEFAULT '',
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (flight_id) REFERENCES flights(id) ON DELETE CASCADE
        )");

        return $pdo;
    }

    public function testExtractImportDataAndSanitizePortableImageUrl(): void {
        $mismatch = extractImportData(['type' => 'flights', 'data' => ['flights' => []]], 'org_charts');
        $this->assertFalse($mismatch['ok']);
        $this->assertStringContainsString('flights', $mismatch['error']);

        $badSchema = extractImportData(['type' => 'org_charts', 'schema_version' => 99, 'data' => []], 'org_charts');
        $this->assertFalse($badSchema['ok']);

        $missingData = extractImportData(['type' => 'org_charts'], 'org_charts');
        $this->assertFalse($missingData['ok']);

        $this->assertSame('uploads/oc.jpg', sanitizePortableImageUrl('uploads/oc.jpg'));
        $this->assertSame('images/ranks/wo.svg', sanitizePortableImageUrl('images/ranks/wo.svg'));
        $this->assertSame('https://example.com/logo.png', sanitizePortableImageUrl('https://example.com/logo.png'));
        $this->assertSame('', sanitizePortableImageUrl('javascript:alert(1)'));
        $this->assertSame('', sanitizePortableImageUrl('data:image/svg+xml,<svg/>'));
        $this->assertSame('', sanitizePortableImageUrl('uploads/../api/config.php'));
    }

    public function testOrgChartsExportAndImportModes(): void {
        $pdo = $this->createTestPdo();

        $seedPayload = buildExportEnvelope('org_charts', [
            'charts' => [
                [
                    'name' => 'Squadron Staff',
                    'subtitle' => '2459 Sqn',
                    'tiers' => [
                        [
                            'title' => 'Command',
                            'accent' => 'gold',
                            'members' => [
                                ['rank' => 'Sqn Ldr', 'name' => 'A. Smith', 'role' => 'OC', 'group' => '', 'photoUrl' => 'javascript:evil()'],
                            ],
                        ],
                    ],
                ],
                [
                    'name' => 'Cadet NCOs',
                    'subtitle' => 'Senior Team',
                    'tiers' => [
                        [
                            'title' => 'Warrant & FS',
                            'accent' => 'deep-blue',
                            'members' => [
                                ['rank' => 'CWO', 'name' => 'B. Jones', 'role' => 'CWO', 'group' => '', 'photoUrl' => 'uploads/cwo.jpg'],
                            ],
                        ],
                    ],
                ],
            ],
        ]);

        // Initial import
        $res = importOrgChartsData($pdo, $seedPayload, 'merge');
        $this->assertTrue($res['ok']);
        $this->assertSame(2, $res['stats']['created']);
        $this->assertSame(0, $res['stats']['updated']);

        // Verify unsafe photoUrl stripped while valid local path preserved
        $allExport = exportOrgChartsData($pdo);
        $this->assertTrue($allExport['ok']);
        $this->assertSame('org_charts', $allExport['envelope']['type']);
        $this->assertCount(2, $allExport['envelope']['data']['charts']);
        $sqnStaffChart = $allExport['envelope']['data']['charts'][1];
        $this->assertSame('Squadron Staff', $sqnStaffChart['name']);
        $this->assertSame('', $sqnStaffChart['tiers'][0]['members'][0]['photoUrl']);

        // Single-chart export
        $singleId = (int)$pdo->query("SELECT id FROM org_charts WHERE name = 'Squadron Staff'")->fetchColumn();
        $singleExport = exportOrgChartsData($pdo, $singleId);
        $this->assertTrue($singleExport['ok']);
        $this->assertCount(1, $singleExport['envelope']['data']['charts']);

        // Missing chart export
        $missingExport = exportOrgChartsData($pdo, 9999);
        $this->assertFalse($missingExport['ok']);

        // Merge update by case-insensitive name + insert new
        $mergePayload = buildExportEnvelope('org_charts', [
            'charts' => [
                ['name' => 'squadron staff', 'subtitle' => 'Updated Subtitle', 'tiers' => []],
                ['name' => 'Wing Staff', 'subtitle' => 'Wing HQ', 'tiers' => []],
            ],
        ]);
        $mergeRes = importOrgChartsData($pdo, $mergePayload, 'merge');
        $this->assertTrue($mergeRes['ok']);
        $this->assertSame(1, $mergeRes['stats']['updated']);
        $this->assertSame(1, $mergeRes['stats']['created']);
        $this->assertSame(3, (int)$pdo->query("SELECT COUNT(*) FROM org_charts")->fetchColumn());

        // Append always inserts new copy
        $appendRes = importOrgChartsData($pdo, $singleExport['envelope'], 'append');
        $this->assertTrue($appendRes['ok']);
        $this->assertSame(1, $appendRes['stats']['created']);
        $this->assertSame(4, (int)$pdo->query("SELECT COUNT(*) FROM org_charts")->fetchColumn());

        // Replace wipes existing charts
        $replaceRes = importOrgChartsData($pdo, $singleExport['envelope'], 'replace');
        $this->assertTrue($replaceRes['ok']);
        $this->assertSame(4, $replaceRes['stats']['deleted']);
        $this->assertSame(1, $replaceRes['stats']['created']);
        $this->assertSame(1, (int)$pdo->query("SELECT COUNT(*) FROM org_charts")->fetchColumn());
    }

    public function testFlightsExportAndImportEnforcesPersecAndModes(): void {
        $pdo = $this->createTestPdo();

        $payload = buildExportEnvelope('flights', [
            'flights' => [
                [
                    'name' => 'Tornado',
                    'position' => 'left',
                    'accent_color' => 'gold',
                    'sort_order' => 1,
                    'ncos' => [
                        ['rank' => 'fsgt', 'display_name' => 'Taylor, Emily (FS)', 'role_label' => 'Flight Sgt', 'sort_order' => 0],
                    ],
                    'cadets' => [
                        ['rank' => 'cdt', 'display_name' => 'Alice Smith', 'role_label' => '', 'sort_order' => 0],
                    ],
                ],
            ],
        ]);

        $res = importFlightsData($pdo, $payload, 'merge');
        $this->assertTrue($res['ok']);
        $this->assertSame(1, $res['stats']['flights_created']);
        $this->assertSame(2, $res['stats']['members_added']);

        $exported = exportFlightsData($pdo);
        $this->assertSame('flights', $exported['type']);
        $this->assertCount(1, $exported['data']['flights']);
        $this->assertSame('FS', $exported['data']['flights'][0]['ncos'][0]['rank']);
        $this->assertSame('E. Taylor', $exported['data']['flights'][0]['ncos'][0]['display_name']);
        $this->assertSame('A. Smith', $exported['data']['flights'][0]['cadets'][0]['display_name']);

        // Merge skips duplicate members
        $mergeAgain = importFlightsData($pdo, $exported, 'merge');
        $this->assertTrue($mergeAgain['ok']);
        $this->assertSame(1, $mergeAgain['stats']['flights_updated']);
        $this->assertSame(0, $mergeAgain['stats']['members_added']);
        $this->assertSame(2, $mergeAgain['stats']['members_skipped']);

        // Replace wipes previous flights & members
        $replacePayload = buildExportEnvelope('flights', [
            'flights' => [
                [
                    'name' => 'Typhoon',
                    'position' => 'right',
                    'accent_color' => 'red',
                    'sort_order' => 0,
                    'ncos' => [],
                    'cadets' => [['rank' => 'Cdt', 'display_name' => 'B. Brown']],
                ],
            ],
        ]);
        $replaceRes = importFlightsData($pdo, $replacePayload, 'replace');
        $this->assertTrue($replaceRes['ok']);
        $this->assertSame(1, $replaceRes['stats']['flights_deleted']);
        $this->assertSame(1, (int)$pdo->query("SELECT COUNT(*) FROM flights")->fetchColumn());
        $this->assertSame(1, (int)$pdo->query("SELECT COUNT(*) FROM flight_members")->fetchColumn());
    }

    public function testMapLocationsExportAndImportSanitizesAndEnforcesSingleHome(): void {
        $pdo = $this->createTestPdo();

        $payload = buildExportEnvelope('map_locations', [
            'locations' => [
                [
                    'name' => '2459 Sqn',
                    'short_label' => '2459',
                    'category' => 'Squadron',
                    'latitude' => 53.845,
                    'longitude' => -2.990,
                    'logo_url' => 'uploads/sqn.png',
                    'is_home' => 1,
                    'description' => '<p>HQ</p><script>alert(1)</script>',
                    'sort_order' => 1,
                ],
                [
                    'name' => 'RAF Cosford',
                    'short_label' => 'COS',
                    'category' => 'RAF Station',
                    'latitude' => 52.640,
                    'longitude' => -2.305,
                    'logo_url' => 'javascript:evil()',
                    'is_home' => 1, // duplicate home should be cleared to 0
                    'description' => '<p>Museum</p>',
                    'sort_order' => 2,
                ],
                [
                    'name' => 'Invalid Coords',
                    'latitude' => 999,
                    'longitude' => -2.0,
                ],
            ],
        ]);

        $res = importMapLocationsData($pdo, $payload, 'merge');
        $this->assertTrue($res['ok']);
        $this->assertSame(2, $res['stats']['created']);
        $this->assertSame(1, $res['stats']['skipped']);

        $exported = exportMapLocationsData($pdo);
        $this->assertCount(2, $exported['data']['locations']);
        $homeCount = array_sum(array_column($exported['data']['locations'], 'is_home'));
        $this->assertSame(1, $homeCount);
        $this->assertStringNotContainsString('<script>', $exported['data']['locations'][0]['description']);
        $this->assertSame('', $exported['data']['locations'][1]['logo_url']);

        // Replace deletes old locations
        $replaceRes = importMapLocationsData($pdo, buildExportEnvelope('map_locations', [
            'locations' => [
                [
                    'name' => 'Inskip Cadet Centre',
                    'short_label' => 'HQ',
                    'category' => 'Training Centre',
                    'latitude' => 53.829,
                    'longitude' => -2.812,
                    'is_home' => 1,
                ],
            ],
        ]), 'replace');
        $this->assertTrue($replaceRes['ok']);
        $this->assertSame(2, $replaceRes['stats']['deleted']);
        $this->assertSame(1, (int)$pdo->query("SELECT COUNT(*) FROM map_locations")->fetchColumn());
    }

    public function testProgrammeExportAndImportPreservesAutocompleteCacheAndUnrelatedMonths(): void {
        $pdo = $this->createTestPdo();

        $pdo->prepare("INSERT INTO settings (`key`, `value`) VALUES (?, ?)")
            ->execute(['programme_autocomplete_cache', json_encode(['activities' => [['name' => 'Drill', 'count' => 5]], 'comments' => []])]);
        $pdo->prepare("INSERT INTO settings (`key`, `value`) VALUES (?, ?)")
            ->execute(['programme_config', json_encode([
                'uniforms' => [['name' => 'No 1', 'color' => '#002F5F']],
                'parade_nights' => ['Monday'],
                'activity_types' => [['name' => 'Drill', 'color' => '#879637']],
                'classifications' => ['First Class'],
                'ranks' => ['Sqn Ldr'],
                'staff' => [['name' => 'A. Smith', 'rank' => 'Sqn Ldr']],
            ])]);
        $pdo->prepare("INSERT INTO settings (`key`, `value`) VALUES (?, ?)")
            ->execute(['programme_2026_1', json_encode(['parade_nights' => [['date' => '2026-01-05']]])]);
        $pdo->exec("INSERT INTO ncos (name, rank, sort_order) VALUES ('J. Doe', 'Sgt', 0)");

        $exported = exportProgrammeData($pdo);
        $this->assertSame('programme', $exported['type']);
        $this->assertArrayHasKey('2026_1', $exported['data']['months']);
        $this->assertArrayNotHasKey('programme_autocomplete_cache', $exported['data']['months']);
        $this->assertCount(1, $exported['data']['ncos']);

        // Merge adds new items and new month without wiping 2026_1
        $mergePayload = buildExportEnvelope('programme', [
            'config' => [
                'uniforms' => [['name' => 'no 1', 'color' => '#112233'], ['name' => 'Greens', 'color' => '#496C60']],
                'parade_nights' => ['Wednesday'],
                'activity_types' => [],
                'classifications' => ['Leading'],
                'ranks' => ['Flt Lt'],
                'staff' => [['name' => 'a. smith', 'rank' => 'Wg Cdr'], ['name' => 'B. Jones', 'rank' => 'CI']],
            ],
            'ncos' => [
                ['name' => 'J. Doe', 'rank' => 'Sgt', 'sort_order' => 0],
                ['name' => 'K. Lee', 'rank' => 'FS', 'sort_order' => 1],
            ],
            'months' => [
                '2026_2' => ['parade_nights' => [['date' => '2026-02-02']]],
            ],
        ]);
        $mergeRes = importProgrammeData($pdo, $mergePayload, 'merge');
        $this->assertTrue($mergeRes['ok']);
        $this->assertTrue($mergeRes['stats']['config_updated']);
        $this->assertSame(1, $mergeRes['stats']['ncos_added']);
        $this->assertSame(1, $mergeRes['stats']['ncos_skipped']);
        $this->assertSame(1, $mergeRes['stats']['months_imported']);

        $afterMerge = exportProgrammeData($pdo);
        $this->assertSame(['Monday', 'Wednesday'], $afterMerge['data']['config']['parade_nights']);
        $this->assertCount(2, $afterMerge['data']['config']['uniforms']);
        $this->assertSame('#112233', $afterMerge['data']['config']['uniforms'][0]['color']);
        $this->assertSame('Wg Cdr', $afterMerge['data']['config']['staff'][0]['rank']);
        $this->assertArrayHasKey('2026_1', $afterMerge['data']['months']);
        $this->assertArrayHasKey('2026_2', $afterMerge['data']['months']);

        // Selective replace of months only leaves config, ncos, and autocomplete cache intact
        $replaceMonthsRes = importProgrammeData(
            $pdo,
            buildExportEnvelope('programme', [
                'config' => ['uniforms' => []],
                'ncos' => [],
                'months' => ['2026_3' => ['parade_nights' => [['date' => '2026-03-02']]]],
            ]),
            'replace',
            ['config' => false, 'ncos' => false, 'months' => true]
        );
        $this->assertTrue($replaceMonthsRes['ok']);
        $this->assertFalse($replaceMonthsRes['stats']['config_updated']);
        $this->assertSame(2, $replaceMonthsRes['stats']['months_deleted']);
        $this->assertSame(1, $replaceMonthsRes['stats']['months_imported']);

        $cacheVal = $pdo->query("SELECT value FROM settings WHERE `key` = 'programme_autocomplete_cache'")->fetchColumn();
        $this->assertNotFalse($cacheVal);
        $this->assertSame(2, (int)$pdo->query("SELECT COUNT(*) FROM ncos")->fetchColumn());
    }

    private function createTempDir(): string {
        $dir = sys_get_temp_dir() . '/sqn_zip_test_' . bin2hex(random_bytes(6));
        mkdir($dir, 0755, true);
        return $dir;
    }

    private function removeDirRecursive(string $dir): void {
        if (!is_dir($dir)) {
            return;
        }
        $items = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($items as $item) {
            if ($item->isDir()) {
                @rmdir($item->getPathname());
            } else {
                @unlink($item->getPathname());
            }
        }
        @rmdir($dir);
    }

    private function writeTinyPng(string $path, int $r = 0, int $g = 47, int $b = 95): void {
        $img = imagecreatetruecolor(8, 8);
        $color = imagecolorallocate($img, $r, $g, $b);
        imagefilledrectangle($img, 0, 0, 7, 7, $color);
        imagepng($img, $path);
        imagedestroy($img);
    }

    public function testMapLocationsZipBundleRoundTripAndReuse(): void {
        $baseDir = $this->createTempDir();
        $destUploads = $this->createTempDir();
        $zipPath = $baseDir . '/export.zip';

        try {
            mkdir($baseDir . '/uploads', 0755, true);
            $this->writeTinyPng($baseDir . '/uploads/crest-a.png', 0, 47, 95);
            $this->writeTinyPng($baseDir . '/uploads/crest-b.png', 198, 12, 48);

            $sourceEnvelope = buildExportEnvelope('map_locations', [
                'locations' => [
                    [
                        'name' => 'Alpha Sqn',
                        'short_label' => 'Alpha',
                        'category' => 'Squadron',
                        'latitude' => 53.84,
                        'longitude' => -3.0,
                        'logo_url' => 'uploads/crest-a.png',
                        'is_home' => 1,
                        'description' => '<p>Home</p>',
                        'sort_order' => 0,
                    ],
                    [
                        'name' => 'Bravo Sqn',
                        'short_label' => 'Bravo',
                        'category' => 'Squadron',
                        'latitude' => 53.9,
                        'longitude' => -2.9,
                        'logo_url' => 'uploads/crest-a.png', // Duplicate local ref should deduplicate
                        'is_home' => 0,
                        'description' => '<p>Shared crest</p>',
                        'sort_order' => 1,
                    ],
                    [
                        'name' => 'Charlie Station',
                        'short_label' => 'Charlie',
                        'category' => 'RAF Station',
                        'latitude' => 52.6,
                        'longitude' => -2.2,
                        'logo_url' => 'https://example.com/external.png',
                        'is_home' => 0,
                        'description' => '<p>External URL kept</p>',
                        'sort_order' => 2,
                    ],
                ],
            ]);

            $bundleRes = buildDataTransferZipBundle($sourceEnvelope, $baseDir, $zipPath);
            $this->assertTrue($bundleRes['ok']);
            $this->assertSame(1, $bundleRes['image_count']);
            $this->assertFileExists($zipPath);

            $inspect = inspectDataTransferZipBundle($zipPath, 'map_locations');
            $this->assertTrue($inspect['ok']);
            $this->assertSame(1, $inspect['bundled_images']);
            $this->assertStringStartsWith('assets/', $inspect['payload']['data']['locations'][0]['logo_url']);
            $this->assertSame(
                $inspect['payload']['data']['locations'][0]['logo_url'],
                $inspect['payload']['data']['locations'][1]['logo_url']
            );
            $this->assertSame('https://example.com/external.png', $inspect['payload']['data']['locations'][2]['logo_url']);

            $pdo = $this->createTestPdo();
            $pdo->exec("CREATE TABLE images (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL,
                title TEXT DEFAULT '',
                description TEXT DEFAULT '',
                tags TEXT DEFAULT '[]'
            )");

            $mat1 = materializeBundleImages($pdo, $zipPath, $inspect['payload'], 'map_locations', $destUploads);
            $this->assertTrue($mat1['ok']);
            $this->assertSame(1, $mat1['images_imported']);
            $this->assertSame(0, $mat1['images_reused']);
            $this->assertSame(0, $mat1['images_skipped']);

            $savedUrl = $mat1['payload']['data']['locations'][0]['logo_url'];
            $this->assertStringStartsWith('uploads/bundle_', $savedUrl);
            $savedFile = basename($savedUrl);
            $this->assertFileExists($destUploads . '/' . $savedFile);
            $this->assertFileExists($destUploads . '/thumb_' . $savedFile);
            $this->assertSame(1, (int)$pdo->query("SELECT COUNT(*) FROM images")->fetchColumn());

            $importRes = importMapLocationsData($pdo, $mat1['payload'], 'replace');
            $this->assertTrue($importRes['ok']);
            $this->assertSame(3, $importRes['stats']['created']);

            // Re-importing the same bundle reuses the content-addressed file and avoids duplicate DB image row
            $mat2 = materializeBundleImages($pdo, $zipPath, $inspect['payload'], 'map_locations', $destUploads);
            $this->assertTrue($mat2['ok']);
            $this->assertSame(0, $mat2['images_imported']);
            $this->assertSame(1, $mat2['images_reused']);
            $this->assertSame(0, $mat2['images_skipped']);
            $this->assertSame(1, (int)$pdo->query("SELECT COUNT(*) FROM images")->fetchColumn());
        } finally {
            $this->removeDirRecursive($baseDir);
            $this->removeDirRecursive($destUploads);
        }
    }

    public function testOrgChartsZipBundleRoundTrip(): void {
        $baseDir = $this->createTempDir();
        $destUploads = $this->createTempDir();
        $zipPath = $baseDir . '/org.zip';

        try {
            mkdir($baseDir . '/uploads', 0755, true);
            $this->writeTinyPng($baseDir . '/uploads/co.png', 10, 20, 30);

            $env = buildExportEnvelope('org_charts', [
                'charts' => [
                    [
                        'name' => 'Command Team',
                        'subtitle' => 'HQ',
                        'tiers' => [
                            [
                                'title' => 'Command',
                                'accent' => 'gold',
                                'members' => [
                                    ['rank' => 'Wg Cdr', 'name' => 'A. Smith', 'role' => 'CO', 'group' => '', 'photoUrl' => 'uploads/co.png'],
                                ],
                            ],
                        ],
                    ],
                ],
            ]);

            $bundleRes = buildDataTransferZipBundle($env, $baseDir, $zipPath);
            $this->assertTrue($bundleRes['ok']);
            $this->assertSame(1, $bundleRes['image_count']);

            $inspect = inspectDataTransferZipBundle($zipPath, 'org_charts');
            $this->assertTrue($inspect['ok']);
            $this->assertSame(1, $inspect['bundled_images']);

            $pdo = $this->createTestPdo();
            $mat = materializeBundleImages($pdo, $zipPath, $inspect['payload'], 'org_charts', $destUploads);
            $this->assertTrue($mat['ok']);
            $this->assertSame(1, $mat['images_imported']);
            $this->assertStringStartsWith('uploads/bundle_', $mat['payload']['data']['charts'][0]['tiers'][0]['members'][0]['photoUrl']);

            $importRes = importOrgChartsData($pdo, $mat['payload'], 'replace');
            $this->assertTrue($importRes['ok']);
            $this->assertSame(1, $importRes['stats']['created']);
        } finally {
            $this->removeDirRecursive($baseDir);
            $this->removeDirRecursive($destUploads);
        }
    }

    public function testZipBundleRejectsUnsafeEntriesMismatchedTypeAndFakeImages(): void {
        $dir = $this->createTempDir();
        $destUploads = $this->createTempDir();

        try {
            // 1. Path traversal entry rejected
            $traversalZip = $dir . '/traversal.zip';
            $this->assertTrue(writePurePhpZip($traversalZip, [
                'data.json' => (string)json_encode(buildExportEnvelope('map_locations', ['locations' => [['name' => 'X']]])),
                '../evil.php' => '<?php echo 1;',
            ]));

            $res1 = inspectDataTransferZipBundle($traversalZip, 'map_locations');
            $this->assertFalse($res1['ok']);
            $this->assertStringContainsString('unsafe', strtolower($res1['error']));

            // 2. Mismatched export type rejected
            $mismatchZip = $dir . '/mismatch.zip';
            $this->assertTrue(writePurePhpZip($mismatchZip, [
                'data.json' => (string)json_encode(buildExportEnvelope('org_charts', ['charts' => []])),
            ]));

            $res2 = inspectDataTransferZipBundle($mismatchZip, 'map_locations');
            $this->assertFalse($res2['ok']);
            $this->assertStringContainsString('org_charts', $res2['error']);

            // 3. Disguised non-image (.php payload named .png) skipped safely
            $fakeZip = $dir . '/fake-img.zip';
            $this->assertTrue(writePurePhpZip($fakeZip, [
                'data.json' => (string)json_encode(buildExportEnvelope('map_locations', [
                    'locations' => [
                        [
                            'name' => 'Bad Crest Sqn',
                            'category' => 'Squadron',
                            'latitude' => 53.8,
                            'longitude' => -3.0,
                            'logo_url' => 'assets/fake.png',
                        ],
                    ],
                ])),
                'assets/fake.png' => '<?php system("id"); ?>',
            ]));

            $insp3 = inspectDataTransferZipBundle($fakeZip, 'map_locations');
            $this->assertTrue($insp3['ok']);
            $pdo = $this->createTestPdo();
            $mat3 = materializeBundleImages($pdo, $fakeZip, $insp3['payload'], 'map_locations', $destUploads);
            $this->assertTrue($mat3['ok']);
            $this->assertSame(0, $mat3['images_imported']);
            $this->assertSame(1, $mat3['images_skipped']);
            $this->assertSame('', $mat3['payload']['data']['locations'][0]['logo_url']);
        } finally {
            $this->removeDirRecursive($dir);
            $this->removeDirRecursive($destUploads);
        }
    }

    public function testPurePhpZipRoundTripAndExampleBundleInspection(): void {
        $dir = $this->createTempDir();
        try {
            $zipPath = $dir . '/pure.zip';
            $entries = [
                'data.json' => '{"hello":"world"}',
                'assets/sample.txt' => str_repeat('RAF Air Cadets ', 20),
            ];
            $this->assertTrue(writePurePhpZip($zipPath, $entries));

            $parsed = readPurePhpZipEntries($zipPath);
            $this->assertTrue($parsed['ok']);
            $this->assertCount(2, $parsed['entries']);
            $this->assertSame($entries['data.json'], extractPurePhpZipEntry($zipPath, $parsed['entries'][0], 1024));
            $this->assertSame($entries['assets/sample.txt'], extractPurePhpZipEntry($zipPath, $parsed['entries'][1], 4096));

            $exampleBundle = dirname(__DIR__, 2) . '/example_data/cumbria-lancashire-wing-squadrons-map-bundle.zip';
            if (is_file($exampleBundle)) {
                $inspect = inspectDataTransferZipBundle($exampleBundle, 'map_locations');
                $this->assertTrue($inspect['ok']);
                $this->assertSame(22, $inspect['bundled_images']);
                $this->assertCount(31, $inspect['payload']['data']['locations']);
            }
        } finally {
            $this->removeDirRecursive($dir);
        }
    }

    public function testListAndResolveExampleDataFiles(): void {
        $exampleDir = dirname(__DIR__, 2) . '/example_data';
        if (!is_dir($exampleDir)) {
            $this->markTestSkipped('example_data directory not present');
        }

        $mapFiles = listExampleDataFiles($exampleDir, 'map_locations');
        $this->assertGreaterThanOrEqual(4, count($mapFiles));
        $this->assertSame('zip', $mapFiles[0]['format']);
        $filenames = array_column($mapFiles, 'filename');
        $this->assertContains('cumbria-lancashire-wing-squadrons-map-bundle.zip', $filenames);
        $this->assertContains('all-map-locations-bundle.json', $filenames);

        $orgFiles = listExampleDataFiles($exampleDir, 'org_charts');
        $this->assertCount(1, $orgFiles);
        $this->assertSame('cumbria-lancashire-wing-staff-org-chart.json', $orgFiles[0]['filename']);
        $this->assertSame('json', $orgFiles[0]['format']);

        $this->assertSame([], listExampleDataFiles($exampleDir, 'flights'));

        $this->assertNotNull(resolveExampleDataFile($exampleDir, 'cumbria-lancashire-wing-staff-org-chart.json'));
        $this->assertNull(resolveExampleDataFile($exampleDir, '../api/config.php'));
        $this->assertNull(resolveExampleDataFile($exampleDir, 'crests/sqn-2459.png'));
    }
}
