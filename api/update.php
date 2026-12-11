<?php
// api/update.php
// This script is automatically included by config.php when the database schema is outdated.
// It assumes $pdo is available and $currentVersion is defined.

if (!isset($pdo) || !isset($currentVersion)) {
    die("Direct access not allowed.");
}

try {
    // Step through each version sequentially
    
    if ($currentVersion < 1) {
        // Version 1: Establish baseline and version tracking
        $pdo->exec("INSERT OR IGNORE INTO settings (`key`, `value`) VALUES ('db_version', '1')");
        $pdo->exec("UPDATE settings SET value = '1' WHERE key = 'db_version'");
        $currentVersion = 1;
    }

    if ($currentVersion < 2) {
        // Version 2: Role Management Permissions
        $pdo->exec("INSERT OR IGNORE INTO permissions (name) VALUES ('manage_roles')");
        $pdo->exec("INSERT OR IGNORE INTO role_permissions (role_id, permission_id) 
            SELECT r.id, p.id FROM roles r, permissions p WHERE r.name = 'Admin' AND p.name = 'manage_roles'");
        
        $pdo->exec("UPDATE settings SET value = '2' WHERE key = 'db_version'");
        $currentVersion = 2;
    }

    if ($currentVersion < 3) {
        // Version 3: View Permissions and Guest Role
        $pdo->exec("INSERT OR IGNORE INTO roles (name) VALUES ('Guest')");

        $viewPerms = ['view_home', 'view_displayboard', 'view_programme', 'view_documents'];
        foreach ($viewPerms as $perm) {
            $pdo->exec("INSERT OR IGNORE INTO permissions (name) VALUES ('$perm')");

            // Give view permission to ALL roles by default to prevent breaking existing setups
            $pdo->exec("INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
                SELECT r.id, p.id FROM roles r, permissions p WHERE p.name = '$perm'");
        }

        $pdo->exec("UPDATE settings SET value = '3' WHERE key = 'db_version'");
        $currentVersion = 3;
    }

    if ($currentVersion < 4) {
        // Version 4: NCO Ordering
        $ncosTableExists = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='ncos'")->fetch();
        if (!$ncosTableExists) {
            $pdo->exec("CREATE TABLE IF NOT EXISTS ncos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                rank TEXT NOT NULL,
                sort_order INTEGER DEFAULT 0
            )");
        } else {
            $ncoCols = array_column($pdo->query("PRAGMA table_info(ncos)")->fetchAll(PDO::FETCH_ASSOC), 'name');
            if (!in_array('sort_order', $ncoCols, true)) {
                $pdo->exec("ALTER TABLE ncos ADD COLUMN sort_order INTEGER DEFAULT 0");
            }
        }
        
        $pdo->exec("UPDATE settings SET value = '4' WHERE key = 'db_version'");
        $currentVersion = 4;
    }

    if ($currentVersion < 5) {
        // Version 5: edit_duties permission
        $pdo->exec("INSERT OR IGNORE INTO permissions (name) VALUES ('edit_duties')");
        
        // Grant edit_duties to Admin, Staff, NCO
        $pdo->exec("INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r, permissions p 
            WHERE p.name = 'edit_duties' AND r.name IN ('Admin', 'Staff', 'NCO')");

        // Revoke edit_programme from NCO
        $pdo->exec("DELETE FROM role_permissions 
            WHERE role_id = (SELECT id FROM roles WHERE name = 'NCO') 
            AND permission_id = (SELECT id FROM permissions WHERE name = 'edit_programme')");

        $pdo->exec("UPDATE settings SET value = '5' WHERE key = 'db_version'");
        $currentVersion = 5;
    }

    if ($currentVersion < 6) {
        // Version 6: Make all usernames lowercase
        $pdo->exec("UPDATE OR IGNORE users SET username = LOWER(username)");

        $pdo->exec("UPDATE settings SET value = '6' WHERE key = 'db_version'");
        $currentVersion = 6;
    }

    if ($currentVersion < 7) {
        // Version 7: Document role-based access, canonical images.created_at, and edit_home permission
        $docsTableExists = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='documents'")->fetch();
        if (!$docsTableExists) {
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
        } else {
            $docCols = array_column($pdo->query("PRAGMA table_info(documents)")->fetchAll(PDO::FETCH_ASSOC), 'name');
            if (!in_array('access_roles', $docCols, true)) {
                $pdo->exec("ALTER TABLE documents ADD COLUMN access_roles TEXT DEFAULT '{}'");
            }
        }

        $imgCols = array_column($pdo->query("PRAGMA table_info(images)")->fetchAll(PDO::FETCH_ASSOC), 'name');
        if (!in_array('created_at', $imgCols, true)) {
            $pdo->exec("ALTER TABLE images ADD COLUMN created_at DATETIME");
            if (in_array('uploaded_at', $imgCols, true)) {
                $pdo->exec("UPDATE images SET created_at = uploaded_at WHERE created_at IS NULL");
            }
        }

        $pdo->exec("INSERT OR IGNORE INTO permissions (name) VALUES ('edit_home')");
        $pdo->exec("INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r, permissions p
            WHERE p.name = 'edit_home' AND r.name IN ('Admin', 'Staff')");

        $pdo->exec("UPDATE settings SET value = '7' WHERE key = 'db_version'");
        $currentVersion = 7;
    }

    if ($currentVersion < 8) {
        // Version 8: set_kiosk permission for device-local kiosk mode
        $pdo->exec("INSERT OR IGNORE INTO permissions (name) VALUES ('set_kiosk')");
        $pdo->exec("INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r, permissions p
            WHERE p.name = 'set_kiosk' AND r.name IN ('Admin', 'Staff')");

        $pdo->exec("UPDATE settings SET value = '8' WHERE key = 'db_version'");
        $currentVersion = 8;
    }

    if ($currentVersion < 9) {
        // Version 9: Temporary QR pairing tokens for passwordless device kiosk toggle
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

        $pdo->exec("UPDATE settings SET value = '9' WHERE key = 'db_version'");
        $currentVersion = 9;
    }

    if ($currentVersion < 10) {
        // Version 10: Track displayboard_last_updated timestamp for automatic slideshow refresh
        $stmt = $pdo->prepare("INSERT OR IGNORE INTO settings (`key`, `value`) VALUES ('displayboard_last_updated', ?)");
        $stmt->execute([(string)(int)round(microtime(true) * 1000)]);

        $pdo->exec("UPDATE settings SET value = '10' WHERE key = 'db_version'");
        $currentVersion = 10;
    }

    if ($currentVersion < 11) {
        // Version 11: Cadet awards table and edit_awards permission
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

        $pdo->exec("INSERT OR IGNORE INTO permissions (name) VALUES ('edit_awards')");
        $pdo->exec("INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r, permissions p
            WHERE p.name = 'edit_awards' AND r.name IN ('Admin', 'Staff')");

        $pdo->exec("UPDATE settings SET value = '11' WHERE key = 'db_version'");
        $currentVersion = 11;
    }

    if ($currentVersion < 12) {
        // Version 12: Map locations, Org charts, Flights tables, and squadron/flights permissions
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

        $pdo->exec("CREATE TABLE IF NOT EXISTS org_charts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            subtitle TEXT DEFAULT '',
            tiers_json TEXT NOT NULL DEFAULT '[]',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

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

        $pdo->exec("INSERT OR IGNORE INTO permissions (name) VALUES ('edit_squadron_info'), ('edit_flights')");

        $pdo->exec("INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r, permissions p
            WHERE p.name = 'edit_squadron_info' AND r.name IN ('Admin', 'Staff')");

        $pdo->exec("INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r, permissions p
            WHERE p.name = 'edit_flights' AND r.name IN ('Admin', 'Staff', 'NCO')");

        $pdo->exec("UPDATE settings SET value = '12' WHERE key = 'db_version'");
        $currentVersion = 12;
    }

} catch (PDOException $e) {
    error_log("Database Update Error: " . $e->getMessage());
    die(IS_DEBUG ? "Database Update Error: " . $e->getMessage() : "Database Update Error.");
}
