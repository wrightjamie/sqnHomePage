<?php
// reset.php
require_once 'api/config.php';
require_once 'api/utils.php';

$message = '';

if (!isset($_SESSION['user_id'])) {
    http_response_code(403);
    die("Access Denied: You must be logged in as an Administrator to view this page.");
}

if (!hasPermission($pdo, 'manage_settings')) {
    http_response_code(403);
    die("Access Denied: Administrator privileges required.");
}

$tokenFile = __DIR__ . '/data/reset_token.json';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $submittedRaw = (string)($_POST['reset_code'] ?? '');
    $submitted = strtoupper((string)preg_replace('/[^A-Za-z0-9]/', '', $submittedRaw));

    if ($submitted === '') {
        $message = "You must enter a terminal reset code to confirm.";
    } elseif (!is_file($tokenFile)) {
        $message = "No active reset code exists. Generate one in the server terminal using: php scripts/generate_reset_code.php";
    } else {
        $tokenData = json_decode((string)file_get_contents($tokenFile), true);
        $expiresAt = (int)($tokenData['expires_at'] ?? 0);
        $attempts = (int)($tokenData['attempts'] ?? 0);
        $hash = (string)($tokenData['hash'] ?? '');

        if (!$tokenData || $hash === '' || time() > $expiresAt) {
            @unlink($tokenFile);
            $message = "This reset code has expired. Generate a new one in the server terminal.";
        } elseif (!password_verify($submitted, $hash)) {
            $attempts++;
            if ($attempts >= 3) {
                @unlink($tokenFile);
                $message = "Invalid reset code. Maximum attempts exceeded — code invalidated. Generate a new code in the terminal.";
            } else {
                $tokenData['attempts'] = $attempts;
                file_put_contents($tokenFile, json_encode($tokenData, JSON_PRETTY_PRINT));
                $remaining = 3 - $attempts;
                $message = "Invalid reset code. {$remaining} attempt(s) remaining.";
            }
        } else {
            // Single-use: invalidate immediately
            @unlink($tokenFile);

            try {
                // Drop all tables in dependency-safe order
                $tables = [
                    'role_permissions',
                    'users',
                    'roles',
                    'permissions',
                    'slides',
                    'slide_sets',
                    'images',
                    'ncos',
                    'documents',
                    'settings',
                ];
                foreach ($tables as $table) {
                    $pdo->exec("DROP TABLE IF EXISTS {$table}");
                }

                // Delete uploaded files while preserving .htaccess and .gitkeep
                $uploadDir = __DIR__ . '/uploads/';
                if (is_dir($uploadDir)) {
                    $files = scandir($uploadDir);
                    if (is_array($files)) {
                        foreach ($files as $entry) {
                            if ($entry === '.' || $entry === '..' || $entry === '.htaccess' || $entry === '.gitkeep') {
                                continue;
                            }
                            $fullPath = $uploadDir . $entry;
                            if (is_file($fullPath)) {
                                unlink($fullPath);
                            }
                        }
                    }
                }

                // Destroy session and expire cookie
                $_SESSION = [];
                if (ini_get('session.use_cookies')) {
                    $params = session_get_cookie_params();
                    setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'] ?? '', $params['secure'] ?? false, $params['httponly'] ?? true);
                }
                if (session_status() === PHP_SESSION_ACTIVE) {
                    session_destroy();
                }

                $message = "Database has been completely reset. <a href='install.php'>Go to Install Page</a>";
            } catch (PDOException $e) {
                $message = IS_DEBUG ? ("Error resetting database: " . htmlspecialchars($e->getMessage())) : "Error resetting database.";
            }
        }
    }
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Reset - Sqn Display Board</title>
    <link rel="stylesheet" href="css/core.css">
    <link rel="stylesheet" href="css/pages/reset.css">
</head>
<body>
    <div class="reset-box">
        <h1>DANGER: Reset Database</h1>
        <p class="warning">This will DELETE ALL slides, slide sets, users, roles, documents, and settings. This action cannot be undone.</p>
        <p class="text-center margin-bottom-md text-sm">To authorize a reset, run <code>php scripts/generate_reset_code.php</code> in the server terminal and enter the generated code below.</p>
        
        <?php if ($message): ?>
            <div class="message"><?php echo $message; ?></div>
        <?php endif; ?>

        <form method="POST">
            <label for="reset_code" class="text-center d-block margin-bottom-sm">Enter your <strong>Terminal Reset Code</strong> to confirm:</label>
            <input type="text" id="reset_code" class="form-control text-center margin-bottom-lg" name="reset_code" placeholder="XXXX-XXXX" autocomplete="off" required>
            
            <button type="submit" class="btn text-error w-100">NUKE DATABASE</button>
        </form>
    </div>
</body>
</html>
