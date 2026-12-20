<?php if (!defined('IN_ROUTER')) { die('Direct access not permitted'); } ?>
<?php
// pages/kiosk_approve.php
require_once 'api/config.php';
require_once 'api/utils.php';
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="csrf-token" content="<?= htmlspecialchars(getCsrfToken()) ?>">
    <title>Kiosk Mode Approval - Squadron Portal</title>
    <link rel="icon" href="uploads/roundel.svg" type="image/svg+xml">
    <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined" rel="stylesheet" />
    <link rel="stylesheet" href="css/core.css?v=<?= file_exists(__DIR__ . '/../css/core.css') ? filemtime(__DIR__ . '/../css/core.css') : '1' ?>">
    <link rel="stylesheet" href="css/components.css?v=<?= file_exists(__DIR__ . '/../css/components.css') ? filemtime(__DIR__ . '/../css/components.css') : '1' ?>">
    <link rel="stylesheet" href="css/pages/kiosk-approve.css?v=<?= file_exists(__DIR__ . '/../css/pages/kiosk-approve.css') ? filemtime(__DIR__ . '/../css/pages/kiosk-approve.css') : '1' ?>">
</head>
<body class="kiosk-approve-page">
    <div class="kiosk-approve-logo">
        <img src="images/rafac-logo-dark.svg" alt="RAF Air Cadets">
    </div>

    <main class="kiosk-approve-card" aria-live="polite">
        <div id="kiosk-approve-loading" class="kiosk-approve-section">
            <h1>Checking Request</h1>
            <p class="text-muted text-sm">Verifying display board pairing code...</p>
        </div>

        <section id="kiosk-approve-error-panel" class="kiosk-approve-section hidden" aria-labelledby="kiosk-approve-error-title">
            <h1 id="kiosk-approve-error-title">Pairing Unavailable</h1>
            <p id="kiosk-approve-error-msg" class="text-muted"></p>
            <div class="kiosk-approve-actions flex-col gap-sm mt-md">
                <a href="index.php?page=displayboard" class="btn btn-secondary w-100 text-center">Go to Display Board</a>
            </div>
        </section>

        <section id="kiosk-approve-login-panel" class="kiosk-approve-section hidden" aria-labelledby="kiosk-approve-login-title">
            <h1 id="kiosk-approve-login-title">Sign In to Approve</h1>
            <p id="kiosk-approve-login-subtitle" class="text-muted text-sm mb-md">Sign in with an account permitted to manage kiosk mode.</p>
            <form id="kiosk-approve-login-form" class="flex-col gap-sm" novalidate>
                <label for="kiosk-approve-username" class="kiosk-approve-label">Username</label>
                <input type="text" id="kiosk-approve-username" name="username" autocomplete="username" placeholder="Username" required>

                <label for="kiosk-approve-password" class="kiosk-approve-label">Password</label>
                <input type="password" id="kiosk-approve-password" name="password" autocomplete="current-password" placeholder="Password" required>

                <p id="kiosk-approve-login-error" class="text-error kiosk-approve-error" role="alert"></p>

                <button type="submit" id="btn-kiosk-approve-login" class="btn btn-primary w-100">Sign In</button>
            </form>
        </section>

        <section id="kiosk-approve-denied-panel" class="kiosk-approve-section hidden" aria-labelledby="kiosk-approve-denied-title">
            <h1 id="kiosk-approve-denied-title">Permission Required</h1>
            <p id="kiosk-approve-denied-msg" class="text-muted">Your current account does not have permission to manage kiosk mode.</p>
            <div class="kiosk-approve-actions flex-col gap-sm mt-md">
                <button type="button" id="btn-kiosk-approve-switch-account" class="btn btn-primary w-100">Switch Account</button>
                <a href="index.php?page=displayboard" class="btn btn-secondary w-100 text-center">Go to Display Board</a>
            </div>
        </section>

        <section id="kiosk-approve-confirm-panel" class="kiosk-approve-section hidden" aria-labelledby="kiosk-approve-title">
            <h1 id="kiosk-approve-title">Confirm Kiosk Change</h1>
            <p id="kiosk-approve-desc" class="text-muted"></p>
            <p id="kiosk-approve-confirm-error" class="text-error kiosk-approve-error" role="alert"></p>
            <div class="kiosk-approve-actions flex-col gap-sm mt-md">
                <button type="button" id="btn-kiosk-approve-confirm" class="btn btn-primary w-100">Approve</button>
                <button type="button" id="btn-kiosk-approve-cancel" class="btn btn-secondary w-100">Cancel</button>
            </div>
        </section>

        <section id="kiosk-approve-done-panel" class="kiosk-approve-section hidden" aria-labelledby="kiosk-approve-done-title">
            <h1 id="kiosk-approve-done-title">Complete</h1>
            <p id="kiosk-approve-done-msg" class="text-muted"></p>
            <div class="kiosk-approve-actions flex-col gap-sm mt-md">
                <a href="index.php?page=displayboard" class="btn btn-secondary w-100 text-center">Return to Portal</a>
            </div>
        </section>
    </main>

    <script type="module" src="js/kiosk-approve.js?v=<?= file_exists(__DIR__ . '/../js/kiosk-approve.js') ? filemtime(__DIR__ . '/../js/kiosk-approve.js') : '1' ?>"></script>
</body>
</html>
