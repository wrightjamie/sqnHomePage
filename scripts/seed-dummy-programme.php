<?php
/**
 * CLI utility to seed realistic dummy Training Programme data for testing
 * the Display Board and Programme Editor without touching production.
 *
 * Usage:
 *   php scripts/seed-dummy-programme.php
 *   php scripts/seed-dummy-programme.php --force
 *   php scripts/seed-dummy-programme.php --year=2026 --month=12 --months=2
 *   php scripts/seed-dummy-programme.php --clear
 */

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    exit("CLI only.\n");
}

require_once __DIR__ . '/../api/programme_helpers.php';
require_once __DIR__ . '/../api/utils.php';

/**
 * Returns default RAFAC Squadron `programme_config` used when seeding a blank DB.
 *
 * @return array<string, mixed>
 */
function buildDefaultDummyProgrammeConfig(): array {
    return [
        'uniforms' => [
            ['name' => 'Blues', 'color' => '#002F5F'],
            ['name' => 'Greens', 'color' => '#496C60'],
            ['name' => 'Sports Kit', 'color' => '#0073CF'],
        ],
        'parade_nights' => ['Monday', 'Thursday'],
        'activity_types' => [
            ['name' => 'Academic', 'color' => '#002F5F'],
            ['name' => 'Drill', 'color' => '#C60C30'],
            ['name' => 'Outdoor', 'color' => '#496C60'],
            ['name' => 'Project', 'color' => '#5482AB'],
            ['name' => 'Sport', 'color' => '#E98300'],
        ],
        'classifications' => ['Junior', 'First Class', 'Leading', 'Senior / Master'],
        'ranks' => ['CWO', 'FS', 'Sgt', 'Cpl', 'L/Cpl', 'Cdt'],
        'staff' => ['Sqn Ldr J. Wright', 'Flt Lt A. Carter', 'WO S. Davies', 'CI M. Patel'],
    ];
}

/**
 * Seeds or clears dummy monthly programme data (and default `programme_config` if missing).
 *
 * @param PDO   $pdo     Active SQLite PDO connection.
 * @param array $options Optional keys: 'year' (int), 'month' (int 1..12), 'months' (int >= 1),
 *                       'force' (bool), 'clear' (bool), 'reset_config' (bool).
 * @return array<string, mixed> Summary of seeded/skipped/cleared months.
 */
function seedDummyProgramme(PDO $pdo, array $options = []): array {
    $startYear = (int)($options['year'] ?? date('Y'));
    $startMonth = (int)($options['month'] ?? date('n'));
    $monthsCount = max(1, (int)($options['months'] ?? 1));
    $force = !empty($options['force']);
    $clear = !empty($options['clear']);
    $resetConfig = !empty($options['reset_config']);

    if ($startMonth < 1 || $startMonth > 12) {
        throw new InvalidArgumentException("Month must be between 1 and 12 (got {$startMonth}).");
    }

    $configStmt = $pdo->prepare("SELECT value FROM settings WHERE key = 'programme_config'");
    $configStmt->execute();
    $existingConfigRaw = $configStmt->fetchColumn();
    $config = is_string($existingConfigRaw) ? json_decode($existingConfigRaw, true) : null;

    $configUpdated = false;
    if ($resetConfig || !is_array($config) || empty($config['parade_nights'])) {
        $config = buildDefaultDummyProgrammeConfig();
        $saveCfg = $pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES ('programme_config', ?)");
        $saveCfg->execute([json_encode($config)]);
        $configUpdated = true;
    }

    $paradeDays = is_array($config['parade_nights'] ?? null) && !empty($config['parade_nights'])
        ? $config['parade_nights']
        : ['Monday', 'Thursday'];

    $uniformNames = array_values(array_filter(array_map(
        static fn($u) => is_array($u) ? (string)($u['name'] ?? '') : (string)$u,
        is_array($config['uniforms'] ?? null) ? $config['uniforms'] : []
    )));
    if (empty($uniformNames)) {
        $uniformNames = ['Blues', 'Greens', 'Sports Kit'];
    }

    $dutyNcos = ['CWO D. Drew', 'FS E. Taylor', 'Sgt L. Sheffield', 'Sgt A. Packford', 'Cpl H. Claesen'];
    $dutyCadets = ['Cdt K. Khajuria', 'Cdt A. Banks', 'Cdt E. Currie', 'Cdt W. Tomlinson', 'Cdt T. Potts'];
    $activityRotations = [
        [
            ['classifications' => ['Junior'], 'activity_type' => 'Drill', 'name' => 'Squad Drill & Turnout', 'instructor' => 'FS E. Taylor'],
            ['classifications' => ['First Class'], 'activity_type' => 'Academic', 'name' => 'Airmanship & Aviation History', 'instructor' => 'Flt Lt A. Carter'],
            ['classifications' => ['Leading'], 'activity_type' => 'Outdoor', 'name' => 'Map Reading & Compass Bearings', 'instructor' => 'WO S. Davies'],
            ['classifications' => ['Senior / Master'], 'activity_type' => 'Project', 'name' => 'Satellite Navigation & Propulsion', 'instructor' => 'Sqn Ldr J. Wright'],
        ],
        [
            ['classifications' => ['All'], 'activity_type' => 'Sport', 'name' => 'Inter-Flight PT & Relay Circuit', 'instructor' => 'Sgt A. Packford'],
            ['classifications' => ['Junior', 'First Class'], 'activity_type' => 'Academic', 'name' => 'Radio Voice Procedure (Blue)', 'instructor' => 'Cpl H. Claesen'],
            ['classifications' => ['Leading'], 'activity_type' => 'Academic', 'name' => 'Principles of Flight', 'instructor' => 'CI M. Patel'],
            ['classifications' => ['Senior / Master'], 'activity_type' => 'Project', 'name' => 'MOI Presentation Workshop', 'instructor' => 'CWO D. Drew'],
        ],
        [
            ['classifications' => ['Junior'], 'activity_type' => 'Outdoor', 'name' => 'Fieldcraft: Camouflage & Concealment', 'instructor' => 'Sgt L. Sheffield'],
            ['classifications' => ['First Class'], 'activity_type' => 'Drill', 'name' => 'Arms Drill & Banner Party Intro', 'instructor' => 'WO S. Davies'],
            ['classifications' => ['Leading', 'Senior / Master'], 'activity_type' => 'Academic', 'name' => 'Air Cadet Cyber & Space Challenge', 'instructor' => 'Flt Lt A. Carter'],
        ],
    ];
    $sampleNotes = [
        ['CO Parade at 19:15 sharp', 'NCO Promotion Interviews in Briefing Room'],
        ['Fieldcraft kit check after First Parade', 'DofE Silver expedition sign-up closes tonight'],
        ['Bring clean trainers for Sports Hall session', 'Wing Shooting Team trials this Sunday'],
    ];

    $seeded = [];
    $skipped = [];
    $cleared = [];

    for ($offset = 0; $offset < $monthsCount; $offset++) {
        $dt = new DateTimeImmutable(sprintf('%04d-%02d-01', $startYear, $startMonth));
        if ($offset > 0) {
            $dt = $dt->modify("+{$offset} months");
        }
        $y = (int)$dt->format('Y');
        $m = (int)$dt->format('n');
        $key = "programme_{$y}_{$m}";

        if ($clear) {
            $delStmt = $pdo->prepare("DELETE FROM settings WHERE key = ?");
            $delStmt->execute([$key]);
            if ($delStmt->rowCount() > 0) {
                $cleared[] = $key;
            }
            continue;
        }

        $checkStmt = $pdo->prepare("SELECT value FROM settings WHERE key = ?");
        $checkStmt->execute([$key]);
        $existingRaw = $checkStmt->fetchColumn();
        $existingDecoded = is_string($existingRaw) ? json_decode($existingRaw, true) : null;
        if (!$force && is_array($existingDecoded) && !empty($existingDecoded['parade_nights'])) {
            $skipped[] = $key;
            continue;
        }

        $dates = getParadeDatesForMonth($y, $m, $paradeDays);
        $paradeNights = [];
        foreach ($dates as $idx => $dateStr) {
            $paradeNights[] = [
                'date' => $dateStr,
                'uniform' => $uniformNames[$idx % count($uniformNames)],
                'notes' => $sampleNotes[$idx % count($sampleNotes)],
                'activities' => $activityRotations[$idx % count($activityRotations)],
                'duty_nco' => $dutyNcos[$idx % count($dutyNcos)],
                'duty_cadet' => $dutyCadets[$idx % count($dutyCadets)],
            ];
        }

        $payload = [
            'parade_nights' => $paradeNights,
            'month_comments' => [
                'Wing Athletics Trials: Saturday 20th — see Noticeboard for transport times',
                'Ensure brassards and boots are parade-ready for CO Inspection',
            ],
        ];

        $saveStmt = $pdo->prepare("INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)");
        $saveStmt->execute([$key, json_encode($payload)]);
        $seeded[$key] = count($paradeNights);
    }

    if (!empty($seeded) || !empty($cleared) || $configUpdated) {
        touchDisplayboardLastUpdated($pdo);
    }

    return [
        'config_updated' => $configUpdated,
        'seeded' => $seeded,
        'skipped' => $skipped,
        'cleared' => $cleared,
    ];
}

if (realpath(__FILE__) === realpath($_SERVER['SCRIPT_FILENAME'] ?? '')) {
    $options = [
        'force' => in_array('--force', $argv, true),
        'clear' => in_array('--clear', $argv, true),
        'reset_config' => in_array('--reset-config', $argv, true),
    ];

    foreach ($argv as $arg) {
        if (strpos($arg, '--year=') === 0) {
            $options['year'] = (int)substr($arg, 7);
        } elseif (strpos($arg, '--month=') === 0) {
            $options['month'] = (int)substr($arg, 8);
        } elseif (strpos($arg, '--months=') === 0) {
            $options['months'] = (int)substr($arg, 9);
        }
    }

    require_once __DIR__ . '/../api/config.php';

    try {
        $result = seedDummyProgramme($pdo, $options);
        if ($result['config_updated']) {
            echo "Seeded default programme_config.\n";
        }
        foreach ($result['seeded'] as $key => $count) {
            echo "Seeded {$key} ({$count} parade nights).\n";
        }
        foreach ($result['skipped'] as $key) {
            echo "Skipped {$key} (already has data; pass --force to overwrite).\n";
        }
        foreach ($result['cleared'] as $key) {
            echo "Cleared {$key}.\n";
        }
    } catch (Throwable $e) {
        fwrite(STDERR, 'Error: ' . $e->getMessage() . "\n");
        exit(1);
    }
}
