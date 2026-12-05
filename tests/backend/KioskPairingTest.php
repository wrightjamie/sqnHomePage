<?php
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../api/kiosk_pairing_helpers.php';

class KioskPairingTest extends TestCase {
    private function createPairingPdo(): PDO {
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
        return $pdo;
    }

    public function testInvalidActionThrowsInvalidArgumentException(): void {
        $pdo = $this->createPairingPdo();
        $this->expectException(\InvalidArgumentException::class);
        createKioskPairingToken($pdo, 'invalid_action', 1000);
    }

    public function testTokenCreationHashesStorageAndValidatesFormat(): void {
        $pdo = $this->createPairingPdo();
        $created = createKioskPairingToken($pdo, 'enable', 1000, 300);

        $token = $created['token'];
        $this->assertTrue(isValidKioskPairingTokenFormat($token));
        $this->assertSame('enable', $created['action']);
        $this->assertSame(1300, $created['expires_at']);
        $this->assertSame(300, $created['expires_in']);

        $storedHash = $pdo->query("SELECT token_hash FROM kiosk_pairing_tokens")->fetchColumn();
        $this->assertSame(hashKioskPairingToken($token), $storedHash);
        $this->assertNotSame($token, $storedHash);
    }

    public function testMalformedTokensAreSafelyRejected(): void {
        $pdo = $this->createPairingPdo();

        $this->assertFalse(isValidKioskPairingTokenFormat(''));
        $this->assertFalse(isValidKioskPairingTokenFormat('short123'));
        $this->assertFalse(isValidKioskPairingTokenFormat(str_repeat('z', 48)));
        $this->assertSame('invalid', inspectKioskPairingToken($pdo, 'not-a-token')['status']);
        $this->assertSame('invalid', pollKioskPairingToken($pdo, 'not-a-token')['status']);
        $this->assertSame(['ok' => false, 'reason' => 'invalid'], approveKioskPairingToken($pdo, 'not-a-token', 1));
        $this->assertFalse(cancelKioskPairingToken($pdo, 'not-a-token'));
    }

    public function testSingleUseApprovalAndPollingLifecycle(): void {
        $pdo = $this->createPairingPdo();
        $token = createKioskPairingToken($pdo, 'enable', 1000, 300)['token'];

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
    }

    public function testExpiredTokenRejection(): void {
        $pdo = $this->createPairingPdo();
        $token = createKioskPairingToken($pdo, 'disable', 2000, 60)['token'];

        $this->assertSame('expired', inspectKioskPairingToken($pdo, $token, 2061)['status']);
        $this->assertSame('expired', pollKioskPairingToken($pdo, $token, 2061)['status']);
        $this->assertSame(['ok' => false, 'reason' => 'expired'], approveKioskPairingToken($pdo, $token, 1, 2061));
    }

    public function testCancellationPreventsApproval(): void {
        $pdo = $this->createPairingPdo();
        $token = createKioskPairingToken($pdo, 'enable', 3000, 300)['token'];

        $this->assertTrue(cancelKioskPairingToken($pdo, $token));
        $this->assertFalse(cancelKioskPairingToken($pdo, $token));
        $this->assertSame('cancelled', pollKioskPairingToken($pdo, $token, 3010)['status']);
        $this->assertSame(['ok' => false, 'reason' => 'already_used'], approveKioskPairingToken($pdo, $token, 1, 3010));
    }

    public function testCleanupAndPendingCapTrimOldestTokens(): void {
        $pdo = $this->createPairingPdo();

        // Fill up to KIOSK_PAIRING_MAX_PENDING tokens
        $firstToken = createKioskPairingToken($pdo, 'enable', 1000, 500)['token'];
        for ($i = 1; $i < KIOSK_PAIRING_MAX_PENDING; $i++) {
            createKioskPairingToken($pdo, 'enable', 1000 + $i, 500);
        }
        $this->assertEquals(KIOSK_PAIRING_MAX_PENDING, $pdo->query("SELECT COUNT(*) FROM kiosk_pairing_tokens WHERE status = 'pending'")->fetchColumn());

        // Creating one more at t=1100 trims the oldest pending token
        $newestToken = createKioskPairingToken($pdo, 'disable', 1100, 500)['token'];
        $this->assertEquals(KIOSK_PAIRING_MAX_PENDING, $pdo->query("SELECT COUNT(*) FROM kiosk_pairing_tokens WHERE status = 'pending'")->fetchColumn());
        $this->assertSame('invalid', inspectKioskPairingToken($pdo, $firstToken, 1100)['status']);
        $this->assertSame('pending', inspectKioskPairingToken($pdo, $newestToken, 1100)['status']);

        // Cancel one, let all prior tokens expire at t=1590, and leave newest pending at expires_at=1600
        $cancelledToken = createKioskPairingToken($pdo, 'enable', 1200, 500)['token'];
        cancelKioskPairingToken($pdo, $cancelledToken);
        cleanupExpiredKioskPairingTokens($pdo, 1590);

        $this->assertSame('invalid', inspectKioskPairingToken($pdo, $cancelledToken, 1590)['status']);
        $this->assertSame('pending', inspectKioskPairingToken($pdo, $newestToken, 1590)['status']);
    }
}
