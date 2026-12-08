<?php
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../api/awards_helpers.php';

class AwardsTest extends TestCase {
    private function createAwardsTestDb(): PDO {
        $pdo = new PDO('sqlite::memory:');
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->exec("CREATE TABLE settings (`key` TEXT PRIMARY KEY, `value` TEXT NOT NULL)");
        $pdo->exec("CREATE TABLE awards (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cadet_key TEXT NOT NULL,
            rank TEXT NOT NULL,
            display_name TEXT NOT NULL,
            category TEXT NOT NULL,
            level TEXT NOT NULL,
            awarded_date DATE NOT NULL,
            source TEXT NOT NULL DEFAULT 'dashy',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(cadet_key, category, level)
        )");
        return $pdo;
    }

    public function testNormalizeInitialSurnameEnforcesPersecFormat(): void {
        $this->assertSame('A. Major', normalizeInitialSurname('Major, Alfie (Cpl)'));
        $this->assertSame('H. Walton', normalizeInitialSurname('Walton, Harvey Lander (Cdt)'));
        $this->assertSame('J. Ball-Scroggie', normalizeInitialSurname('Ball-Scroggie, Jessie-Lou (Cdt)'));
        $this->assertSame('D. Drew', normalizeInitialSurname('D. Drew'));
        $this->assertSame('E. Taylor', normalizeInitialSurname('Emma Taylor'));
        $this->assertNull(normalizeInitialSurname('SingleName'));
        $this->assertNull(normalizeInitialSurname(''));
    }

    public function testResolveAwardCutoffDateClampsMonthEndProperly(): void {
        $this->assertSame('2026-02-28', resolveAwardCutoffDate('1m', null, '2026-03-31'));
        $this->assertSame('2024-02-29', resolveAwardCutoffDate('1m', null, '2024-03-31'));
        $this->assertSame('2026-09-07', resolveAwardCutoffDate('3m', null, '2026-12-07'));
        $this->assertSame('2026-06-07', resolveAwardCutoffDate('6m', null, '2026-12-07'));
        $this->assertSame('2026-08-15', resolveAwardCutoffDate('since', '2026-08-15', '2026-12-07'));
        $this->assertNull(resolveAwardCutoffDate('all', null, '2026-12-07'));
    }

    public function testValidateAwardRecordRejectsInvalidDatesAndNormalizesRanks(): void {
        $valid = validateAwardRecord([
            'cadet_key' => 'dashy_abc123',
            'rank' => 'FSgt',
            'display_name' => 'Taylor, Emma (FS)',
            'category' => 'First Aid',
            'level' => 'Silver',
            'awarded_date' => '2026-01-18',
        ], 'dashy');

        $this->assertNotNull($valid);
        $this->assertSame('FS', $valid['rank']);
        $this->assertSame('E. Taylor', $valid['display_name']);

        $badDate = validateAwardRecord([
            'rank' => 'Cdt',
            'display_name' => 'A. Major',
            'category' => 'Space',
            'level' => 'Blue',
            'awarded_date' => '2026-02-30',
        ], 'manual');
        $this->assertNull($badDate);

        // Undated rows allowed for Dashy matrix imports, rejected for manual entries
        $undatedDashy = validateAwardRecord([
            'cadet_key' => 'dashy_matrix1',
            'rank' => 'Cdt',
            'display_name' => 'A. Major',
            'category' => 'Space',
            'level' => 'Blue',
            'awarded_date' => '',
        ], 'dashy');
        $this->assertNotNull($undatedDashy);
        $this->assertSame('', $undatedDashy['awarded_date']);

        $undatedManual = validateAwardRecord([
            'rank' => 'Cdt',
            'display_name' => 'A. Major',
            'category' => 'Space',
            'level' => 'Blue',
            'awarded_date' => '',
        ], 'manual');
        $this->assertNull($undatedManual);
    }

    public function testImportAwardsBatchPreservesExistingDateWhenMatrixRowMerges(): void {
        $pdo = $this->createAwardsTestDb();
        $pdo->exec("INSERT INTO awards (cadet_key, rank, display_name, category, level, awarded_date, source) VALUES
            ('dashy_m1', 'Cdt', 'A. Alpha', 'First Aid', 'Blue', '2026-11-16', 'dashy')
        ");

        $res = importAwardsBatch($pdo, [
            [
                'cadet_key' => 'dashy_m1',
                'rank' => 'Cpl',
                'display_name' => 'A. Alpha',
                'category' => 'First Aid',
                'level' => 'Blue',
                'awarded_date' => '',
            ],
            [
                'cadet_key' => 'dashy_m1',
                'rank' => 'Cpl',
                'display_name' => 'A. Alpha',
                'category' => 'Classifications',
                'level' => 'Senior',
                'awarded_date' => '',
            ],
        ], 'merge');

        $this->assertSame(2, $res['imported']);
        $firstAidDate = $pdo->query("SELECT awarded_date FROM awards WHERE category = 'First Aid'")->fetchColumn();
        $this->assertSame('2026-11-16', $firstAidDate);
        $classDate = $pdo->query("SELECT awarded_date FROM awards WHERE category = 'Classifications'")->fetchColumn();
        $this->assertSame('', $classDate);
    }

    public function testImportAwardsBatchSyncsCategoriesPreservesManualAndUpdatesPromotions(): void {
        $pdo = $this->createAwardsTestDb();

        // Pre-existing manual award (Classifications) and manual award for a cadet who gets promoted
        $pdo->exec("INSERT INTO awards (cadet_key, rank, display_name, category, level, awarded_date, source) VALUES
            ('dashy_k1', 'Cdt', 'A. Major', 'Classifications', 'First Class', '2026-04-01', 'manual'),
            ('dashy_old', 'Cdt', 'B. Gone', 'First Aid', 'Blue', '2026-01-10', 'dashy'),
            ('dashy_other', 'Sgt', 'L. Sheffield', 'Space', 'Blue', '2025-10-01', 'dashy')
        ");

        $res = importAwardsBatch($pdo, [
            [
                'cadet_key' => 'dashy_k1',
                'rank' => 'Cpl',
                'display_name' => 'A. Major',
                'category' => 'First Aid',
                'level' => 'Bronze',
                'awarded_date' => '2026-11-20',
            ],
            [
                'cadet_key' => 'dashy_k2',
                'rank' => 'Cdt',
                'display_name' => 'H. Walton',
                'category' => 'First Aid',
                'level' => 'Blue',
                'awarded_date' => '2026-11-05',
            ],
        ], 'sync_categories');

        $this->assertSame(2, $res['imported']);
        $this->assertSame(['First Aid'], $res['categories']);

        // Old Dashy First Aid record should be replaced, Space record untouched, manual Classification preserved + rank promoted to Cpl
        $rows = $pdo->query("SELECT cadet_key, rank, category, level, source FROM awards ORDER BY category, level")->fetchAll(PDO::FETCH_ASSOC);
        $this->assertCount(4, $rows);

        $manualClass = $pdo->query("SELECT rank, source FROM awards WHERE cadet_key = 'dashy_k1' AND category = 'Classifications'")->fetch(PDO::FETCH_ASSOC);
        $this->assertSame('Cpl', $manualClass['rank']);
        $this->assertSame('manual', $manualClass['source']);

        $goneCount = (int)$pdo->query("SELECT COUNT(*) FROM awards WHERE cadet_key = 'dashy_old'")->fetchColumn();
        $this->assertSame(0, $goneCount);

        $spaceCount = (int)$pdo->query("SELECT COUNT(*) FROM awards WHERE category = 'Space'")->fetchColumn();
        $this->assertSame(1, $spaceCount);
    }

    public function testMatrixSmartSyncPreservesDatesPrunesLeaversAndAssumesNewDates(): void {
        $pdo = $this->createAwardsTestDb();

        // Seed existing dated PTS List data (including co-held Amateur Radio Foundation + Silver Radio, and a leaver)
        $pdo->exec("INSERT INTO awards (cadet_key, rank, display_name, category, level, awarded_date, source) VALUES
            ('dashy_alice', 'Cdt', 'A. Alpha', 'Classifications', 'First Class', '', 'dashy'),
            ('dashy_alice', 'Cdt', 'A. Alpha', 'Radio', 'Amateur Radio Foundation', '2026-03-08', 'dashy'),
            ('dashy_alice', 'Cdt', 'A. Alpha', 'Radio', 'Radio - Communicator (Silver)', '2026-09-27', 'dashy'),
            ('dashy_alice', 'Cdt', 'A. Alpha', 'First Aid', 'Blue', '2023-03-23', 'dashy'),
            ('dashy_leaver', 'Cdt', 'L. Leaver', 'First Aid', 'Blue', '2025-01-01', 'dashy'),
            ('manual_alice', 'Cdt', 'A. Alpha', 'Special', 'Squadron Trophy', '2026-10-01', 'manual')
        ");

        // Matrix drop: Alice promoted to Cpl, upgraded to Leading, still holds Silver Radio, First Aid expired (absent), Space Blue is brand new
        $res = importAwardsBatch($pdo, [
            [
                'cadet_key' => 'dashy_alice',
                'rank' => 'Cpl',
                'display_name' => 'A. Alpha',
                'category' => 'Classifications',
                'level' => 'Leading',
                'awarded_date' => '',
            ],
            [
                'cadet_key' => 'dashy_alice',
                'rank' => 'Cpl',
                'display_name' => 'A. Alpha',
                'category' => 'Radio',
                'level' => 'Radio - Communicator (Silver)',
                'awarded_date' => '',
            ],
            [
                'cadet_key' => 'dashy_alice',
                'rank' => 'Cpl',
                'display_name' => 'A. Alpha',
                'category' => 'Space',
                'level' => 'Blue',
                'awarded_date' => '',
            ],
        ], 'sync_categories', [
            'format' => 'matrix',
            'roster_keys' => ['dashy_alice'],
            'matrix_categories' => ['Classifications', 'Radio', 'First Aid', 'Space'],
            'assume_date_for_new' => true,
            'reference_date' => '2026-12-08',
        ]);

        $this->assertSame(2, $res['assumed_dates']); // Leading + Space Blue

        // Leaver removed
        $this->assertEquals(0, $pdo->query("SELECT COUNT(*) FROM awards WHERE cadet_key = 'dashy_leaver'")->fetchColumn());
        // Alice's expired First Aid removed
        $this->assertEquals(0, $pdo->query("SELECT COUNT(*) FROM awards WHERE cadet_key = 'dashy_alice' AND category = 'First Aid'")->fetchColumn());
        // Old First Class removed and replaced by Leading stamped with reference_date
        $this->assertEquals(0, $pdo->query("SELECT COUNT(*) FROM awards WHERE cadet_key = 'dashy_alice' AND level = 'First Class'")->fetchColumn());
        $this->assertSame('2026-12-08', $pdo->query("SELECT awarded_date FROM awards WHERE cadet_key = 'dashy_alice' AND level = 'Leading'")->fetchColumn());
        // Co-held Amateur Radio Foundation preserved with exact date + Silver Radio kept its exact date
        $this->assertSame('2026-03-08', $pdo->query("SELECT awarded_date FROM awards WHERE cadet_key = 'dashy_alice' AND level = 'Amateur Radio Foundation'")->fetchColumn());
        $this->assertSame('2026-09-27', $pdo->query("SELECT awarded_date FROM awards WHERE cadet_key = 'dashy_alice' AND level = 'Radio - Communicator (Silver)'")->fetchColumn());
        // Brand-new Space Blue stamped with assumed date, then upgraded when a later PTS List CSV arrives
        $this->assertSame('2026-12-08', $pdo->query("SELECT awarded_date FROM awards WHERE cadet_key = 'dashy_alice' AND category = 'Space'")->fetchColumn());
        // Manual award preserved
        $this->assertEquals(1, $pdo->query("SELECT COUNT(*) FROM awards WHERE source = 'manual'")->fetchColumn());

        // Subsequent PTS List drop upgrades assumed Space Blue date to exact date without touching Classifications
        importAwardsBatch($pdo, [
            [
                'cadet_key' => 'dashy_alice',
                'rank' => 'Cpl',
                'display_name' => 'A. Alpha',
                'category' => 'Space',
                'level' => 'Blue',
                'awarded_date' => '2026-11-30',
            ],
        ], 'sync_categories', [
            'format' => 'list',
        ]);
        $this->assertSame('2026-11-30', $pdo->query("SELECT awarded_date FROM awards WHERE cadet_key = 'dashy_alice' AND category = 'Space'")->fetchColumn());
        $this->assertSame('Leading', $pdo->query("SELECT level FROM awards WHERE cadet_key = 'dashy_alice' AND category = 'Classifications'")->fetchColumn());
    }
}
