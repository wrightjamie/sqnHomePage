<?php
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../api/programme_helpers.php';

class ProgrammeSlideNightTest extends TestCase {
    private PDO $pdo;

    protected function setUp(): void {
        $this->pdo = new PDO('sqlite::memory:');
        $this->pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $this->pdo->exec("CREATE TABLE settings (`key` TEXT PRIMARY KEY, `value` TEXT)");

        $this->setSetting('programme_config', [
            'parade_nights' => ['Monday', 'Thursday'],
            'classifications' => ['Junior', 'First Class', 'Leading', 'Senior / Master'],
        ]);

        // December 2026: Thu 3, Mon 7, Thu 10, Thu 31
        $this->setSetting('programme_2026_12', [
            'month_comments' => ['Christmas Dinner 17 Dec', 'No parade 24 Dec'],
            'parade_nights' => [
                [
                    'date' => '2026-12-03',
                    'uniform' => 'Dark Blue',
                    'duty_nco' => 'Sgt Smith',
                    'duty_cadet' => 'Cdt Brown',
                    'notes' => ['Inspection'],
                    'activities' => [],
                ],
                [
                    'date' => '2026-12-07',
                    'uniform' => 'Light Blue',
                    'duty_nco' => 'FS Jones',
                    'duty_cadet' => 'Cdt Taylor',
                    'notes' => [],
                    'activities' => [],
                ],
                [
                    'date' => '2026-12-31',
                    'uniform' => 'Civvis',
                    'duty_nco' => 'CWO Green',
                    'duty_cadet' => '',
                    'notes' => ['New Year Eve'],
                    'activities' => [],
                ],
            ],
        ]);

        // January 2027: Mon 4
        $this->setSetting('programme_2027_1', [
            'month_comments' => ['Welcome Back 2027'],
            'parade_nights' => [
                [
                    'date' => '2027-01-04',
                    'uniform' => 'Greens',
                    'duty_nco' => 'Sgt Adams',
                    'duty_cadet' => 'Cdt Patel',
                    'notes' => [],
                    'activities' => [],
                ],
            ],
        ]);
    }

    private function setSetting(string $key, array $value): void {
        $stmt = $this->pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)");
        $stmt->execute([$key, json_encode($value)]);
    }

    public function testNextModeReturnsTonightWhenTodayIsParadeNight(): void {
        // 2026-12-03 is Thursday (configured parade night)
        $res = resolveProgrammeSlideNight($this->pdo, 'next', null, '2026-12-03');

        $this->assertSame('2026-12-03', $res['date']);
        $this->assertNotNull($res['night']);
        $this->assertSame('Dark Blue', $res['night']['uniform']);
        $this->assertSame('2026-11-30', $res['prev_date']);
        $this->assertSame('2026-12-07', $res['next_date']);
    }

    public function testNextModeRollsForwardWhenTodayIsNotParadeNightAndAcrossYearBoundary(): void {
        // Saturday 2026-12-05 -> Monday 2026-12-07
        $sat = resolveProgrammeSlideNight($this->pdo, 'next', null, '2026-12-05');
        $this->assertSame('2026-12-07', $sat['date']);
        $this->assertNotNull($sat['night']);
        $this->assertSame('Light Blue', $sat['night']['uniform']);
        $this->assertSame('2026-12-03', $sat['prev_date']);
        $this->assertSame('2026-12-10', $sat['next_date']);

        // Thursday 2026-12-31 -> Tonight
        $nyEve = resolveProgrammeSlideNight($this->pdo, 'next', null, '2026-12-31');
        $this->assertSame('2026-12-31', $nyEve['date']);
        $this->assertSame('Civvis', $nyEve['night']['uniform']);
        $this->assertSame('2026-12-28', $nyEve['prev_date']);
        $this->assertSame('2027-01-04', $nyEve['next_date']);

        // Friday 2027-01-01 -> Monday 2027-01-04
        $nyDay = resolveProgrammeSlideNight($this->pdo, 'next', null, '2027-01-01');
        $this->assertSame('2027-01-04', $nyDay['date']);
        $this->assertNotNull($nyDay['night']);
        $this->assertSame('Greens', $nyDay['night']['uniform']);
        $this->assertSame('2026-12-31', $nyDay['prev_date']);
        $this->assertSame('2027-01-07', $nyDay['next_date']);
    }

    public function testLegacyTodayModeShowsTonightOnParadeNightsAndRollsForwardOffDays(): void {
        $onParade = resolveProgrammeSlideNight($this->pdo, 'today', null, '2026-12-03');
        $this->assertSame('2026-12-03', $onParade['date']);
        $this->assertNotNull($onParade['night']);

        $offDay = resolveProgrammeSlideNight($this->pdo, 'today', null, '2026-12-05');
        $this->assertSame('2026-12-07', $offDay['date']);
        $this->assertNotNull($offDay['night']);
    }

    public function testSpecialSavedEntryOnNonStandardWeekdayIsShownToday(): void {
        // Saturday 2026-12-05 has an explicit special parade entry saved
        $dec = json_decode((string)$this->pdo->query("SELECT `value` FROM settings WHERE `key` = 'programme_2026_12'")->fetchColumn(), true);
        $dec['parade_nights'][] = [
            'date' => '2026-12-05',
            'uniform' => 'Greens',
            'duty_nco' => 'Sgt Special',
            'duty_cadet' => '',
            'notes' => ['Squadron Dining-In'],
            'activities' => [],
        ];
        $this->setSetting('programme_2026_12', $dec);

        $nextRes = resolveProgrammeSlideNight($this->pdo, 'next', null, '2026-12-05');
        $todayRes = resolveProgrammeSlideNight($this->pdo, 'today', null, '2026-12-05');

        $this->assertSame('2026-12-05', $nextRes['date']);
        $this->assertSame('Sgt Special', $nextRes['night']['duty_nco']);
        $this->assertSame('2026-12-05', $todayRes['date']);
    }

    public function testFollowingModeSkipsTonightEvenOnParadeNight(): void {
        // Thursday 2026-12-03 -> skips tonight, returns Monday 2026-12-07
        $res = resolveProgrammeSlideNight($this->pdo, 'following', null, '2026-12-03');

        $this->assertSame('2026-12-07', $res['date']);
        $this->assertNotNull($res['night']);
        $this->assertSame('Light Blue', $res['night']['uniform']);
    }

    public function testSpecificModeTargetsRequestedDateAndFallsBackOnInvalidDate(): void {
        $valid = resolveProgrammeSlideNight($this->pdo, 'specific', '2026-12-03', '2026-12-07');
        $this->assertSame('2026-12-03', $valid['date']);
        $this->assertSame('Dark Blue', $valid['night']['uniform']);

        $invalid = resolveProgrammeSlideNight($this->pdo, 'specific', '2026-02-31', '2026-12-07');
        $this->assertSame('2026-12-07', $invalid['date']);
    }

    public function testEmptyParadeNightsConfigUsesSavedNightsAndComputesPrevNextDates(): void {
        $this->setSetting('programme_config', ['parade_nights' => []]);

        // Off-day 2026-12-05 resolves earliest saved night >= today (2026-12-07)
        $res = resolveProgrammeSlideNight($this->pdo, 'next', null, '2026-12-05');
        $this->assertSame('2026-12-07', $res['date']);
        $this->assertNotNull($res['night']);
        $this->assertSame('2026-12-03', $res['prev_date']);
        $this->assertSame('2026-12-31', $res['next_date']);

        // Across month boundary from 2026-12-31 to 2027-01-04
        $endYear = resolveProgrammeSlideNight($this->pdo, 'next', null, '2026-12-31');
        $this->assertSame('2026-12-31', $endYear['date']);
        $this->assertSame('2026-12-07', $endYear['prev_date']);
        $this->assertSame('2027-01-04', $endYear['next_date']);
    }

    public function testReturnsBothMonthNotesAndMonthComments(): void {
        $res = resolveProgrammeSlideNight($this->pdo, 'next', null, '2026-12-05');

        $expected = ['Christmas Dinner 17 Dec', 'No parade 24 Dec'];
        $this->assertSame($expected, $res['month_notes']);
        $this->assertSame($expected, $res['month_comments']);
    }

    public function testReturnsConfiguredClassificationsOrder(): void {
        $res = resolveProgrammeSlideNight($this->pdo, 'next', null, '2026-12-05');

        $this->assertSame(['Junior', 'First Class', 'Leading', 'Senior / Master'], $res['classifications']);
    }
}
