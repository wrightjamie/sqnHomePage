<?php
// scripts/generate_reset_code.php
// Generates a short-lived, single-use terminal confirmation code for reset.php.

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die("CLI access only.\n");
}

$dataDir = __DIR__ . '/../data';
if (!is_dir($dataDir)) {
    mkdir($dataDir, 0755, true);
}

$alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
$maxIdx = strlen($alphabet) - 1;
$rawCode = '';
for ($i = 0; $i < 8; $i++) {
    $rawCode .= $alphabet[random_int(0, $maxIdx)];
}

$formattedCode = substr($rawCode, 0, 4) . '-' . substr($rawCode, 4, 4);
$expiresAt = time() + 900; // 15 minutes

$payload = [
    'hash' => password_hash($rawCode, PASSWORD_DEFAULT),
    'expires_at' => $expiresAt,
    'attempts' => 0,
];

$tokenFile = $dataDir . '/reset_token.json';
if (file_put_contents($tokenFile, json_encode($payload, JSON_PRETTY_PRINT)) === false) {
    fwrite(STDERR, "Failed to write reset token file: {$tokenFile}\n");
    exit(1);
}
@chmod($tokenFile, 0600);

echo "========================================\n";
echo " One-Time System Reset Code\n";
echo "========================================\n";
echo " Code:    {$formattedCode}\n";
echo " Expires: " . date('Y-m-d H:i:s T', $expiresAt) . " (15 minutes)\n";
echo "----------------------------------------\n";
echo " Enter this code on reset.php while logged in as an Administrator.\n";
echo " The code becomes invalid after 1 use or 3 failed attempts.\n";
