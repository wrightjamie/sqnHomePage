# Air Cadet Displayboard

A dynamic digital display board, squadron homepage, and training management web application built for an RAF Air Cadet Squadron (`2459 Squadron`).

## Features

- **Dynamic Display Board (`index.php?page=displayboard`)**: Full-screen looping slideshows supporting text, image, rich HTML, QR code, and live Training Programme slides, with drag-and-drop slide ordering, touch swipe navigation, and expandable playback controls.
- **Slideshow-Only Kiosk Mode**: Three ways to lock or unlock a display board into distraction-free kiosk mode (preserving playback controls, swipe navigation, programme date navigation, and the RAF brand swoosh while hiding menus, login controls, slide-set tabs, and editing tools):
  1. **URL Flag**: Open `index.php?kiosk=1` (or `?kiosk=true`; override a saved device setting with `?kiosk=0`).
  2. **Admin Panel Toggle**: Under **Admin → Display Settings → Device Kiosk Mode**, users with the `set_kiosk` permission can lock or unlock the current browser using `localStorage`.
  3. **5-Tap Logo QR Phone Approval**: Designed for keyboardless display boards — tap the RAFAC logo 5 times on the Display Board to display a 5-minute single-use QR code (`index.php?page=kiosk_approve&token=...`), approve from a phone signed in with `set_kiosk` permission (or use the collapsible on-device sign-in fallback), and the board updates automatically.
- **Customizable Home Page (`index.php?page=home`)**: Configurable multi-column grid widgets (title, search, time, weather forecast, resource link groups) with rotating background images.
- **Training Programme (`index.php?page=programme`)**: Interactive monthly parade-night schedule with duty rosters (`edit_duties`), customizable uniforms/activities/classifications/staff, and bulk rename/promotion across upcoming parade nights.
- **Document Management (`index.php?page=documents`)**: Rich-text policies and documents (Quill editor + server-side `DOMDocument` HTML sanitization), custom URL slugs, revision history, and per-role visibility/editing rules (`access_roles`).
- **Role-Based Access Control & Admin Panel (`index.php?page=admin`)**: Granular permissions across `Admin`, `Staff`, `NCO`, `Guest`, and custom roles (including `set_kiosk`), user approval workflow, focal-point image gallery management, and site menu/default-page settings.
- **Security & Automatic Migrations**: Magic-byte + MIME image upload verification, XSS sanitization for rich HTML, SHA-256 hashed single-use kiosk pairing tokens, CLI emergency password-reset code generation (`scripts/generate_reset_code.php`), and automatic SQLite schema upgrades (`api/config.php` + `api/update.php`, currently v9).

## Technology Stack

- **Frontend**: Vanilla HTML5, modern CSS (RAF brand variables in `css/core.css`, native `<dialog>`), and ES Module JavaScript (using the centralized `apiFetch` wrapper).
- **Backend**: PHP 8.2+ with SQLite (`pdo_sqlite`, `gd`, `fileinfo`, `dom`, `libxml` extensions) and standardized `jsonResponse` / `jsonError` API helpers.
- **Testing & CI**: PHPUnit 10 (`composer test` / `./vendor/bin/phpunit`) for backend tests, Jest + JSDOM (`npm test`) for frontend unit tests, and GitHub Actions (`.github/workflows/tests.yml`).

## Setup & Local Development

1. Clone this repository to a PHP 8.2+ web server (Apache/Nginx or local PHP built-in server) with `pdo_sqlite`, `gd`, `fileinfo`, `dom`, and `libxml` enabled.
2. Start a local development server:
   - Generic PHP:
     ```bash
     php -S localhost:8000
     ```
   - Windows (XAMPP):
     ```powershell
     C:\xampp\php\php.exe -S localhost:8000
     ```
3. Initialize the SQLite database (optionally seeding sample slides and demo users):
   ```bash
   curl -X POST http://localhost:8000/install.php -d "admin_username=admin&admin_password=password&seed_data=on"
   ```
   Or visit `http://localhost:8000/install.php` in your browser.
4. Open the portal:
   - **Display Board**: `index.php` (or `index.php?page=displayboard`)
   - **Kiosk URL Mode**: `index.php?kiosk=1`
   - **Admin Dashboard**: `index.php?page=admin`

> **Note for QR Phone Approval:** When testing QR pairing locally, open the display board via your machine's LAN IP address (e.g. `http://192.168.x.x:8000`) rather than `localhost` so your phone can reach the approval URL.

## Testing

### Frontend (Jest + JSDOM)

```bash
npm install
npm test
```

### Backend (PHPUnit)

```bash
composer install
composer test
# or:
./vendor/bin/phpunit
```

GitHub Actions (`.github/workflows/tests.yml`) runs both `test-backend` and `test-frontend` on pushes and pull requests to `dev`, `master`, and `main`.

## Release & Branching Workflow

- **`dev`**: Active development and bug-fix branch.
- **`master`**: Live production branch (`origin/master`), fast-forwarded from `dev` after testing.
- **Versioning**: Releases follow SemVer via `node scripts/bump-version.js <fix|minor|major> -m "Summary of changes" --commit --tag`, which updates `VERSION`, `package.json`, and `CHANGELOG.md`, commits on `dev`, and creates tag `vX.Y.Z`. Local `.githooks/` and the GitHub Actions `check-version` / `publish-release` jobs validate version bumps and changelog notes when promoting to `master`.

## Architecture

- `api/`: PHP JSON API endpoints, configuration (`config.php`), schema installer (`init_db.php`) & sequential migrations (`update.php`), and testable helpers (`utils.php`, `kiosk_pairing_helpers.php`, `document_helpers.php`, `programme_helpers.php`, `version_helpers.php`).
- `pages/`: Server-rendered page views routed via `index.php` (`displayboard.php`, `home.php`, `programme.php`, `documents.php`, `admin.php`, `profile.php`, `login.php`, `register.php`, `kiosk_approve.php`).
- `components/`: Reusable UI partials (navigation/controls menu, RAF swoosh SVG, login modal, gallery modal, image editor, and `kiosk_guard.php`).
- `js/` & `css/`: Page scripts, modular utilities (`js/utils/`), toast component (`js/components/`), and page/component stylesheets.
- `data/`: SQLite database directory (monthly training schedules and `programme_config` are stored as JSON blobs inside SQLite's `settings` table).
- `uploads/`: User-uploaded images and generated thumbnails (ignored in git).
- `scripts/`: CLI release/version tooling (`bump-version.js`, `check-version-bump.js`) and emergency reset helper (`generate_reset_code.php`).
- `tests/`: Automated test suites under `tests/frontend/` (Jest) and `tests/backend/` (PHPUnit).
