<?php
/**
 * CLI Utility: Seed Dummy Flights & Members for Display Board Testing.
 *
 * Usage:
 *   C:\xampp\php\php.exe scripts\seed-dummy-flights.php
 *   C:\xampp\php\php.exe scripts\seed-dummy-flights.php --reset
 */
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    exit("CLI only\n");
}

require_once __DIR__ . '/../api/config.php';
require_once __DIR__ . '/../api/utils.php';

$reset = in_array('--reset', $argv ?? [], true);

$existingCount = (int)$pdo->query("SELECT COUNT(*) FROM flights")->fetchColumn();
if ($existingCount > 0 && !$reset) {
    echo "Flights already exist ({$existingCount}). Pass --reset to replace them with dummy data.\n";
    exit(0);
}

$seed = [
    [
        'name' => 'SNCO Team',
        'position' => 'top',
        'accent_color' => 'gold',
        'sort_order' => 1,
        'ncos' => [
            ['rank' => 'CWO', 'display_name' => 'D. Drew', 'role_label' => 'Squadron CWO'],
            ['rank' => 'FS', 'display_name' => 'E. Taylor', 'role_label' => 'IC Training'],
            ['rank' => 'FS', 'display_name' => 'M. Patel', 'role_label' => 'IC Discipline'],
            ['rank' => 'Sgt', 'display_name' => 'L. Sheffield', 'role_label' => 'Adjutant NCO'],
            ['rank' => 'Sgt', 'display_name' => 'T. Horabin', 'role_label' => 'Stores NCO']
        ],
        'cadets' => []
    ],
    [
        'name' => 'Tornado',
        'position' => 'left',
        'accent_color' => 'deep-blue',
        'sort_order' => 2,
        'ncos' => [
            ['rank' => 'Sgt', 'display_name' => 'A. Major', 'role_label' => 'Flight Sgt'],
            ['rank' => 'Cpl', 'display_name' => 'H. Claesen', 'role_label' => 'Flight NCO'],
            ['rank' => 'Cpl', 'display_name' => 'J. Power', 'role_label' => 'Flight NCO']
        ],
        'cadets' => [
            'J. Ball-Scroggie', 'D. Brooke', 'K. Cawkwell', 'O. Coe', 'E. Dickinson', 'L. Holdsworth',
            'A. Kagoli', 'M. Lawton', 'B. Morris', 'N. Needham', 'R. Osei', 'P. Parker',
            'S. Quinn', 'T. Richards', 'W. Shaw', 'Z. Turner', 'C. Ward', 'F. Yates'
        ]
    ],
    [
        'name' => 'Typhoon',
        'position' => 'right',
        'accent_color' => 'light-blue',
        'sort_order' => 3,
        'ncos' => [
            ['rank' => 'Sgt', 'display_name' => 'K. Khajuria', 'role_label' => 'Flight Sgt'],
            ['rank' => 'Cpl', 'display_name' => 'E. Banks', 'role_label' => 'Flight NCO'],
            ['rank' => 'Cpl', 'display_name' => 'V. Lowe', 'role_label' => 'Flight NCO']
        ],
        'cadets' => [
            'A. Abbott', 'C. Barker', 'E. Clarke', 'G. Dawson', 'H. Edwards', 'I. Fletcher',
            'K. Skalik', 'L. Green', 'M. Harris', 'O. Irving', 'P. Jenkins', 'R. Kelly',
            'S. Lambert', 'T. Morgan', 'U. Nolan', 'W. Owen', 'Y. Price', 'Z. Reid'
        ]
    ],
    [
        'name' => 'Lightning',
        'position' => 'bottom',
        'accent_color' => 'red',
        'sort_order' => 4,
        'ncos' => [
            ['rank' => 'Sgt', 'display_name' => 'T. Wright', 'role_label' => 'Training Flight NCO'],
            ['rank' => 'Cpl', 'display_name' => 'R. Evans', 'role_label' => 'Instructor NCO']
        ],
        'cadets' => [
            'A. Adams', 'B. Bennett', 'C. Carter', 'D. Davies', 'E. Ellis', 'F. Foster',
            'G. Gibson', 'H. Hughes', 'J. Jones', 'K. King', 'L. Lewis', 'M. Mitchell',
            'N. Nelson', 'P. Phillips'
        ]
    ]
];

$pdo->exec('PRAGMA foreign_keys = ON');
$pdo->beginTransaction();
try {
    if ($reset) {
        $pdo->exec("DELETE FROM flight_members");
        $pdo->exec("DELETE FROM flights");
    }

    $stmtFlight = $pdo->prepare("INSERT INTO flights (name, position, accent_color, sort_order) VALUES (?, ?, ?, ?)");
    $stmtMember = $pdo->prepare(
        "INSERT INTO flight_members (flight_id, member_type, rank, display_name, role_label, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)"
    );

    $totalMembers = 0;
    foreach ($seed as $f) {
        $stmtFlight->execute([$f['name'], $f['position'], $f['accent_color'], $f['sort_order']]);
        $fid = (int)$pdo->lastInsertId();

        $order = 1;
        foreach ($f['ncos'] as $nco) {
            $stmtMember->execute([$fid, 'nco', $nco['rank'], $nco['display_name'], $nco['role_label'], $order++]);
            $totalMembers++;
        }
        $cOrder = 1;
        foreach ($f['cadets'] as $cadetName) {
            $stmtMember->execute([$fid, 'cadet', 'Cdt', $cadetName, '', $cOrder++]);
            $totalMembers++;
        }
    }

    touchDisplayboardLastUpdated($pdo);
    $pdo->commit();
    echo "Seeded " . count($seed) . " flights and {$totalMembers} members successfully.\n";
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fwrite(STDERR, "Error seeding flights: " . $e->getMessage() . "\n");
    exit(1);
}
