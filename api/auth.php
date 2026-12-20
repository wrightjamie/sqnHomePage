<?php
// api/auth.php
require_once 'config.php';
require_once 'utils.php';

$action = $_GET['action'] ?? '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    requireCsrfToken();
    $data = getRequestData('POST');
    
    if ($action === 'login') {
        $username = strtolower(trim($data['username'] ?? ''));
        $password = $data['password'] ?? '';
        $ip = $_SERVER['REMOTE_ADDR'] ?? 'cli';
        if (!checkRateLimit("login:{$ip}:{$username}", 10, 300)) {
            jsonError('Too many login attempts. Please try again in a few minutes.', 429);
        }
        
        $stmt = $pdo->prepare("SELECT * FROM users WHERE username = ?");
        $stmt->execute([$username]);
        $user = $stmt->fetch();
        
        if ($user && password_verify($password, $user['password_hash'])) {
            if ($user['status'] === 'pending') {
                jsonError('Account is pending approval by an administrator.', 403);
            } elseif ($user['status'] !== 'active') {
                jsonError('Account is disabled.', 403);
            }
            if (session_status() === PHP_SESSION_ACTIVE) {
                session_regenerate_id(true);
            }
            $_SESSION['user_id'] = $user['id'];
            $_SESSION['username'] = $user['username'];
            $_SESSION['display_name'] = $user['display_name'];
            $newCsrf = regenerateCsrfToken();
            jsonResponse(['message' => 'Logged in', 'csrf_token' => $newCsrf]);
        } else {
            jsonError('Invalid credentials', 401);
        }
    }
    
    if ($action === 'register') {
        $ip = $_SERVER['REMOTE_ADDR'] ?? 'cli';
        if (!checkRateLimit("register:{$ip}", 5, 900)) {
            jsonError('Too many registration attempts. Please try again later.', 429);
        }
        $username = strtolower(trim($data['username'] ?? ''));
        $password = $data['password'] ?? '';
        $display_name = trim($data['display_name'] ?? '');

        if (empty($username) || empty($password) || empty($display_name)) {
            jsonError('All fields are required', 400);
        }

        $stmt = $pdo->prepare("SELECT id FROM users WHERE username = ?");
        $stmt->execute([$username]);
        if ($stmt->fetch()) {
            jsonError('Username already taken', 400);
        }

        $hash = password_hash($password, PASSWORD_DEFAULT);
        $stmt = $pdo->prepare("INSERT INTO users (username, password_hash, display_name, status, role_id) VALUES (?, ?, ?, 'pending', NULL)");
        if ($stmt->execute([$username, $hash, $display_name])) {
            jsonResponse(['message' => 'Registration successful, awaiting approval']);
        } else {
            jsonError('Registration failed', 500);
        }
    }

    if ($action === 'update_profile') {
        if (!isset($_SESSION['user_id'])) {
            jsonError('Unauthorized', 401);
        }
        $display_name = trim($data['display_name'] ?? '');
        if (empty($display_name)) {
            jsonError('Display name cannot be empty', 400);
        }

        $stmt = $pdo->prepare("UPDATE users SET display_name = ? WHERE id = ?");
        if ($stmt->execute([$display_name, $_SESSION['user_id']])) {
            $_SESSION['display_name'] = $display_name;
            jsonResponse(['success' => true]);
        } else {
            jsonError('Failed to update profile', 500);
        }
    }

    if ($action === 'change_password') {
        if (!isset($_SESSION['user_id'])) {
            jsonError('Unauthorized', 401);
        }
        $old_password = (string)($data['old_password'] ?? '');
        $new_password = (string)($data['new_password'] ?? '');

        if ($old_password === '' || $new_password === '') {
            jsonError('Current and new passwords are required', 400);
        }
        
        $stmt = $pdo->prepare("SELECT * FROM users WHERE id = ?");
        $stmt->execute([$_SESSION['user_id']]);
        $user = $stmt->fetch();
        
        if ($user && password_verify($old_password, $user['password_hash'])) {
            $new_hash = password_hash($new_password, PASSWORD_DEFAULT);
            $updateStmt = $pdo->prepare("UPDATE users SET password_hash = ? WHERE id = ?");
            $updateStmt->execute([$new_hash, $_SESSION['user_id']]);
            jsonResponse(['success' => true]);
        } else {
            jsonError('Incorrect current password', 400);
        }
    }
}

if ($action === 'logout') {
    requireMethod(['POST']);
    requireCsrfToken();
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'] ?? '', $params['secure'] ?? false, $params['httponly'] ?? true);
    }
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_destroy();
    }
    jsonResponse(['message' => 'Logged out']);
}

if ($action === 'status') {
    $loggedIn = isset($_SESSION['user_id']);
    $role = null;
    $permissions = [];
    $displayName = null;

    if ($loggedIn) {
        $stmt = $pdo->prepare("
            SELECT u.display_name, u.status, r.name as role_name
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            WHERE u.id = ?
        ");
        $stmt->execute([$_SESSION['user_id']]);
        $user = $stmt->fetch();
        if ($user && $user['status'] === 'active') {
            $role = $user['role_name'];
            $displayName = $user['display_name'];

            $permStmt = $pdo->prepare("
                SELECT p.name
                FROM permissions p
                JOIN role_permissions rp ON p.id = rp.permission_id
                JOIN users u ON u.role_id = rp.role_id
                WHERE u.id = ?
            ");
            $permStmt->execute([$_SESSION['user_id']]);
            $permissions = $permStmt->fetchAll(PDO::FETCH_COLUMN);
        } else {
            // User not found or no longer active
            $_SESSION = [];
            if (session_status() === PHP_SESSION_ACTIVE) {
                session_destroy();
            }
            $loggedIn = false;
        }
    }

    jsonResponse([
        'logged_in' => $loggedIn,
        'username' => $loggedIn ? $_SESSION['username'] : null,
        'display_name' => $displayName,
        'role' => $role,
        'permissions' => $permissions,
        'csrf_token' => getCsrfToken()
    ]);
}

jsonError('Invalid action', 400);
?>
