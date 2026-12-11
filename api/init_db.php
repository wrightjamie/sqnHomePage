<?php
// api/init_db.php
if (!defined('IN_INSTALLER')) {
    http_response_code(403);
    die('Direct access not permitted');
}

require_once __DIR__ . '/config.php';

try {
    // Create roles table
    $pdo->exec("CREATE TABLE IF NOT EXISTS roles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL
    )");

    // Create permissions table
    $pdo->exec("CREATE TABLE IF NOT EXISTS permissions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL
    )");

    // Create role_permissions table
    $pdo->exec("CREATE TABLE IF NOT EXISTS role_permissions (
        role_id INTEGER,
        permission_id INTEGER,
        PRIMARY KEY (role_id, permission_id),
        FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
        FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
    )");

    // Create users table
    $pdo->exec("CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        display_name TEXT DEFAULT '',
        status TEXT DEFAULT 'pending',
        role_id INTEGER DEFAULT NULL,
        FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE SET NULL
    )");

    // Handle existing users migration (if users table had an older schema)
    $columns = $pdo->query("PRAGMA table_info(users)")->fetchAll(PDO::FETCH_ASSOC);
    $colNames = array_column($columns, 'name');

    if (!in_array('display_name', $colNames, true)) {
        $pdo->exec("ALTER TABLE users ADD COLUMN display_name TEXT DEFAULT ''");
    }
    if (!in_array('status', $colNames, true)) {
        $pdo->exec("ALTER TABLE users ADD COLUMN status TEXT DEFAULT 'active'");
    }
    if (!in_array('role_id', $colNames, true)) {
        $pdo->exec("ALTER TABLE users ADD COLUMN role_id INTEGER DEFAULT NULL");
    }

    // Create slide_sets table
    $pdo->exec("CREATE TABLE IF NOT EXISTS slide_sets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        icon TEXT DEFAULT 'folder',
        is_active INTEGER DEFAULT 0,
        display_order INTEGER DEFAULT 0
    )");

    // Create slides table
    $pdo->exec("CREATE TABLE IF NOT EXISTS slides (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slide_set_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        content TEXT NOT NULL,
        display_order INTEGER DEFAULT 0,
        FOREIGN KEY (slide_set_id) REFERENCES slide_sets(id) ON DELETE CASCADE
    )");

    // Create images table (canonical schema uses created_at)
    $pdo->exec("CREATE TABLE IF NOT EXISTS images (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        filename TEXT UNIQUE NOT NULL,
        title TEXT DEFAULT '',
        description TEXT DEFAULT '',
        tags TEXT DEFAULT '[]',
        focus_x INTEGER DEFAULT 50,
        focus_y INTEGER DEFAULT 50,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )");

    // Create settings table
    $pdo->exec("CREATE TABLE IF NOT EXISTS settings (
        `key` TEXT PRIMARY KEY,
        `value` TEXT NOT NULL
    )");

    // Seed initial displayboard update timestamp
    $initUpdatedStmt = $pdo->prepare("INSERT OR IGNORE INTO settings (`key`, `value`) VALUES ('displayboard_last_updated', ?)");
    $initUpdatedStmt->execute([(string)(int)round(microtime(true) * 1000)]);

    // Create documents table
    $pdo->exec("CREATE TABLE IF NOT EXISTS documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        issue_number TEXT DEFAULT '1.0',
        issue_date DATE,
        history TEXT DEFAULT '[]',
        slug TEXT UNIQUE,
        access_roles TEXT DEFAULT '{}'
    )");

    // Create ncos table
    $pdo->exec("CREATE TABLE IF NOT EXISTS ncos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        rank TEXT NOT NULL,
        sort_order INTEGER DEFAULT 0
    )");

    // Create kiosk pairing tokens table for QR phone approval
    $pdo->exec("CREATE TABLE IF NOT EXISTS kiosk_pairing_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT UNIQUE NOT NULL,
        action TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        approved_by INTEGER DEFAULT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
    )");

    // Create awards table for cadet badges & achievements
    $pdo->exec("CREATE TABLE IF NOT EXISTS awards (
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
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_awards_date ON awards(awarded_date)");
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_awards_category ON awards(category)");

    // Create map_locations table for Area Map slides
    $pdo->exec("CREATE TABLE IF NOT EXISTS map_locations (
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
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_map_locations_category ON map_locations(category)");

    // Create org_charts table for Org Chart slides
    $pdo->exec("CREATE TABLE IF NOT EXISTS org_charts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        subtitle TEXT DEFAULT '',
        tiers_json TEXT NOT NULL DEFAULT '[]',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )");

    // Create flights & flight_members tables for Flights slides
    $pdo->exec("CREATE TABLE IF NOT EXISTS flights (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        position TEXT NOT NULL DEFAULT 'left' CHECK(position IN ('top','left','right','bottom')),
        accent_color TEXT DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )");
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_flights_position ON flights(position)");

    $pdo->exec("CREATE TABLE IF NOT EXISTS flight_members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        flight_id INTEGER NOT NULL,
        member_type TEXT NOT NULL DEFAULT 'cadet' CHECK(member_type IN ('nco','cadet')),
        rank TEXT NOT NULL DEFAULT 'Cdt',
        display_name TEXT NOT NULL,
        role_label TEXT DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (flight_id) REFERENCES flights(id) ON DELETE CASCADE
    )");
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_flight_members_flight ON flight_members(flight_id)");

    // Seed default roles and permissions if they don't exist
    $stmt = $pdo->query("SELECT COUNT(*) FROM roles");
    if ($stmt->fetchColumn() == 0) {
        $pdo->exec("INSERT INTO roles (name) VALUES ('Admin'), ('Staff'), ('NCO'), ('Guest')");

        $pdo->exec("INSERT INTO permissions (name) VALUES
            ('manage_users'),
            ('manage_roles'),
            ('manage_settings'),
            ('edit_slides'),
            ('edit_home'),
            ('edit_programme'),
            ('edit_duties'),
            ('edit_awards'),
            ('edit_squadron_info'),
            ('edit_flights'),
            ('set_kiosk'),
            ('view_home'),
            ('view_displayboard'),
            ('view_programme'),
            ('view_documents')
        ");

        // Admin gets all permissions
        $pdo->exec("INSERT INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r, permissions p WHERE r.name = 'Admin'");

        // Staff gets edit_slides, edit_home, edit_programme, edit_duties, edit_awards, edit_squadron_info, edit_flights, set_kiosk and views
        $pdo->exec("INSERT INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r, permissions p
            WHERE r.name = 'Staff' AND p.name IN ('edit_slides', 'edit_home', 'edit_programme', 'edit_duties', 'edit_awards', 'edit_squadron_info', 'edit_flights', 'set_kiosk', 'view_home', 'view_displayboard', 'view_programme', 'view_documents')");

        // NCO gets edit_duties, edit_flights and views
        $pdo->exec("INSERT INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r, permissions p
            WHERE r.name = 'NCO' AND p.name IN ('edit_duties', 'edit_flights', 'view_home', 'view_displayboard', 'view_programme', 'view_documents')");

        // Guest gets views
        $pdo->exec("INSERT INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r, permissions p
            WHERE r.name = 'Guest' AND p.name IN ('view_home', 'view_displayboard', 'view_programme', 'view_documents')");
    }

    // Seed default admin user if none exist
    $stmt = $pdo->query("SELECT COUNT(*) FROM users");
    $count = $stmt->fetchColumn();

    if ($count == 0) {
        $username = 'admin';
        $password = 'admin'; // Updated by install.php when submitted
        $hash = password_hash($password, PASSWORD_DEFAULT);

        $stmt = $pdo->query("SELECT id FROM roles WHERE name = 'Admin'");
        $adminRoleId = $stmt->fetchColumn();

        $stmt = $pdo->prepare("INSERT INTO users (username, password_hash, display_name, status, role_id) VALUES (?, ?, ?, 'active', ?)");
        $stmt->execute([$username, $hash, 'Administrator', $adminRoleId]);
    } else {
        // Ensure default admin user has Admin role if unassigned
        $stmt = $pdo->query("SELECT id FROM roles WHERE name = 'Admin'");
        $adminRoleId = $stmt->fetchColumn();
        if ($adminRoleId) {
            $pdo->prepare("UPDATE users SET role_id = ? WHERE role_id IS NULL AND username = 'admin'")->execute([$adminRoleId]);
        }
    }
} catch (PDOException $e) {
    error_log("DB Init Error: " . $e->getMessage());
    die(IS_DEBUG ? "DB Init Error: " . $e->getMessage() : "DB Init Error.");
}
