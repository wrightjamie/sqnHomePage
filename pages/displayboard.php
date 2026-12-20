<?php if (!defined('IN_ROUTER')) { die('Direct access not permitted'); } ?>
<?php
// pages/displayboard.php
require_once 'api/config.php';
require_once 'api/utils.php';

requirePagePermission($pdo, 'view_displayboard');

$isKiosk = isKioskModeRequest();
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="csrf-token" content="<?= htmlspecialchars(getCsrfToken()) ?>">
    <title>Sqn Display Board</title>
    <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined" rel="stylesheet" />
    <link href="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css" rel="stylesheet">
    <?php if (!$isKiosk): ?>
    <link href="https://cdn.jsdelivr.net/npm/quill@2.0.2/dist/quill.snow.css" rel="stylesheet">
    <?php endif; ?>
    <link rel="stylesheet" href="css/core.css?v=<?= file_exists(__DIR__ . '/../css/core.css') ? filemtime(__DIR__ . '/../css/core.css') : '1' ?>">
    <link rel="stylesheet" href="css/components.css?v=<?= file_exists(__DIR__ . '/../css/components.css') ? filemtime(__DIR__ . '/../css/components.css') : '1' ?>">
    <link rel="stylesheet" href="css/pages/index.css?v=<?= file_exists(__DIR__ . '/../css/pages/index.css') ? filemtime(__DIR__ . '/../css/pages/index.css') : '1' ?>">
    <link rel="stylesheet" href="css/pages/displayboard-awards.css?v=<?= file_exists(__DIR__ . '/../css/pages/displayboard-awards.css') ? filemtime(__DIR__ . '/../css/pages/displayboard-awards.css') : '1' ?>">
    <link rel="stylesheet" href="css/pages/displayboard-squadron.css?v=<?= file_exists(__DIR__ . '/../css/pages/displayboard-squadron.css') ? filemtime(__DIR__ . '/../css/pages/displayboard-squadron.css') : '1' ?>">
    <link rel="icon" href="uploads/roundel.svg" type="image/svg+xml">
</head>
<body<?= $isKiosk ? ' class="kiosk-mode"' : '' ?>>
    <?php $kioskGuardMode = 'apply'; include 'components/kiosk_guard.php'; ?>
    <div id="display-container" class="flex-col">
        <!-- Slides will be rendered here -->
        <div id="slide-viewer"></div>

        <?php if (!$isKiosk): ?>
        <!-- Slideshow Selection Menu -->
        <div id="slideshow-menu" class="hidden">
            <!-- Tabs will be dynamically inserted here -->
        </div>
        <?php endif; ?>

        <!-- Interactive UI Layer -->
        <?php include 'components/menu.php'; ?>
    </div>

    <!-- Brand Swoosh Sidebar -->
    <header id="swoosh-sidebar">
        <div class="swoosh-desktop">
            <?php
                $swooshOrientation = 'vertical';
                include 'components/swoosh.php';
            ?>
        </div>
        <div class="swoosh-mobile">
            <?php
                $swooshOrientation = 'horizontal';
                $swooshClass = 'header-swoosh-svg';
                include 'components/swoosh.php';
            ?>
        </div>

        <div class="header-titles">
            <h1 class="swoosh-sidebar-text">2459 Squadron</h1>
        </div>

        <!-- Logo -->
        <div id="logo-container">
            <img src="images/rafac-logo.svg" alt="RAF Air Cadets">
        </div>
    </header>

    <?php if (!$isKiosk): ?>
    <!-- Modals -->
    <dialog id="reorder-modal" class="modal" closedby="any" aria-label="Reorder Slides">
        <div class="modal-content flex-col">
            <h2>Reorder Slides</h2>
            <div id="reorder-list" class="flex-col gap-sm mb-md reorder-list-container">
                <!-- Reorder items injected here -->
            </div>
            <div class="flex-row gap-sm">
                <button id="btn-save-reorder" class="btn-primary" type="button">Save Order</button>
                <button id="btn-cancel-reorder" class="btn-secondary" type="button">Cancel</button>
            </div>
        </div>
    </dialog>

    <dialog id="prog-settings-dialog" class="prog-settings-dialog" aria-labelledby="prog-settings-dialog-title" closedby="any">
        <div class="prog-settings-dialog-body flex-col">
            <h2 id="prog-settings-dialog-title">Programme Slide Settings</h2>
            <input type="hidden" id="prog-slide-id">

            <label for="prog-slide-mode" class="prog-form-label">Date Mode</label>
            <select id="prog-slide-mode" class="prog-form-input">
                <option value="next">Tonight / Next Parade Night</option>
                <option value="following">Following Parade Night (After Tonight)</option>
                <option value="specific">Specific Date</option>
            </select>

            <div id="prog-slide-date-container" class="hidden">
                <label for="prog-slide-date" class="prog-form-label">Specific Date</label>
                <input type="date" id="prog-slide-date" class="prog-form-input">
            </div>

            <div class="flex-row gap-sm justify-end">
                <button type="button" class="btn btn-secondary" data-action="closeProgrammeSettings">Cancel</button>
                <button type="button" class="btn btn-primary" data-action="saveProgrammeSettings">Save</button>
            </div>
        </div>
    </dialog>

    <?php include 'components/gallery.php'; ?>
    <?php include 'components/image_editor.php'; ?>

    <dialog id="awards-slide-dialog" class="kiosk-exit-dialog awards-slide-dialog" aria-labelledby="awards-slide-dialog-title" closedby="any">
        <form id="awards-slide-form" class="awards-dialog-form flex-col gap-sm">
            <h2 id="awards-slide-dialog-title">Awards Slide Settings</h2>
            <input type="hidden" id="awards-slide-id" value="">

            <label for="awards-slide-mode" class="kiosk-exit-label">Slide Mode</label>
            <select id="awards-slide-mode" class="awards-dialog-input">
                <option value="recent">Recent Awards (Cards by Badge &amp; Timeline)</option>
                <option value="honour">Roll of Honour (Single Category Across All Levels)</option>
                <option value="summary">Full List / Unit Qualification Summary</option>
                <option value="individual">Individual Award Spotlight (Photo + Badge)</option>
            </select>

            <label for="awards-slide-title" class="kiosk-exit-label">Slide Title</label>
            <input type="text" id="awards-slide-title" class="awards-dialog-input" placeholder="e.g. Recent Cadet Awards">

            <div id="awards-opt-timeline-wrap" class="flex-col gap-xs">
                <label for="awards-slide-timeline" class="kiosk-exit-label">Timeline Window</label>
                <select id="awards-slide-timeline" class="awards-dialog-input">
                    <option value="1m">Last 1 Month</option>
                    <option value="3m" selected>Last 3 Months</option>
                    <option value="6m">Last 6 Months</option>
                    <option value="since">Since Specific Date</option>
                    <option value="all">All Current Cadets</option>
                </select>
                <div id="awards-opt-since-wrap" class="hidden">
                    <label for="awards-slide-since-date" class="kiosk-exit-label">Since Date</label>
                    <input type="date" id="awards-slide-since-date" class="awards-dialog-input">
                </div>
            </div>

            <div id="awards-opt-category-wrap" class="flex-col gap-xs">
                <label for="awards-slide-category" class="kiosk-exit-label">Category</label>
                <select id="awards-slide-category" class="awards-dialog-input"></select>
            </div>

            <div id="awards-opt-toggles-wrap" class="flex-col gap-xs">
                <label class="awards-dialog-check">
                    <input type="checkbox" id="awards-slide-highest-only" checked>
                    <span>Show each cadet's highest held level only</span>
                </label>
                <label id="awards-opt-hide-empty-wrap" class="awards-dialog-check">
                    <input type="checkbox" id="awards-slide-hide-empty" checked>
                    <span>Hide categories with 0 holders</span>
                </label>
            </div>

            <div id="awards-opt-individual-wrap" class="flex-col gap-xs hidden">
                <label for="awards-slide-prefill" class="kiosk-exit-label">Pre-fill from Saved Award (Optional)</label>
                <select id="awards-slide-prefill" class="awards-dialog-input">
                    <option value="">-- Choose a saved award to auto-fill --</option>
                </select>

                <div class="awards-dialog-grid2">
                    <div>
                        <label for="awards-slide-rank" class="kiosk-exit-label">Rank</label>
                        <select id="awards-slide-rank" class="awards-dialog-input">
                            <option value="Cdt">Cdt</option>
                            <option value="L/Cpl">L/Cpl</option>
                            <option value="Cpl">Cpl</option>
                            <option value="Sgt">Sgt</option>
                            <option value="FS">FS</option>
                            <option value="CWO">CWO</option>
                        </select>
                    </div>
                    <div>
                        <label for="awards-slide-recipient" class="kiosk-exit-label">Cadet (Initial. Surname)</label>
                        <input type="text" id="awards-slide-recipient" class="awards-dialog-input" placeholder="e.g. A. Major">
                    </div>
                </div>

                <label for="awards-slide-level-select" class="kiosk-exit-label">Badge / Achievement</label>
                <select id="awards-slide-level-select" class="awards-dialog-input"></select>
                <input type="text" id="awards-slide-level-custom" class="awards-dialog-input hidden" placeholder="e.g. Cadet of the Month">

                <label for="awards-slide-awarded-date" class="kiosk-exit-label">Date Awarded</label>
                <input type="date" id="awards-slide-awarded-date" class="awards-dialog-input">

                <label for="awards-slide-description" class="kiosk-exit-label">Citation / Notes (Optional)</label>
                <textarea id="awards-slide-description" class="awards-dialog-input" rows="2" placeholder="Optional citation shown on the plaque..."></textarea>
            </div>

            <div class="flex-row justify-end gap-sm mt-sm">
                <button type="button" id="btn-cancel-awards-dialog" class="btn btn-secondary">Cancel</button>
                <button type="submit" id="btn-save-awards-dialog" class="btn btn-primary" autofocus>Save Slide</button>
            </div>
        </form>
    </dialog>

    <!-- Area Map Slide Settings Dialog -->
    <dialog id="map-slide-dialog" class="kiosk-exit-dialog map-slide-dialog" aria-labelledby="map-slide-dialog-title" closedby="any">
        <form id="map-slide-form" class="awards-dialog-form flex-col gap-sm">
            <h2 id="map-slide-dialog-title">Area Map Slide Settings</h2>
            <input type="hidden" id="map-slide-id">

            <label class="awards-dialog-label" for="map-slide-title">Slide Title</label>
            <input type="text" id="map-slide-title" class="awards-dialog-input" placeholder="e.g. Local Area Squadrons">

            <div class="map-dialog-locations-head">
                <span class="awards-dialog-label">Locations to Include</span>
                <div class="map-dialog-filter-pills" id="map-dialog-category-actions">
                    <button type="button" class="btn btn-sm btn-secondary" data-map-select="all">All</button>
                    <button type="button" class="btn btn-sm btn-secondary" data-map-select="Squadron">Squadrons</button>
                    <button type="button" class="btn btn-sm btn-secondary" data-map-select="RAF Station">RAF Stations</button>
                    <button type="button" class="btn btn-sm btn-secondary" data-map-select="Training Centre">Training Centres</button>
                    <button type="button" class="btn btn-sm btn-secondary" data-map-select="none">Clear</button>
                </div>
            </div>
            <div id="map-slide-locations-list" class="map-dialog-locations-list"></div>

            <div class="map-dialog-preview-head">
                <span class="awards-dialog-label">Map View &amp; Extremes (drag/zoom preview)</span>
                <button type="button" id="btn-map-fit-selected" class="btn btn-sm btn-secondary">Fit to Selected</button>
            </div>
            <div id="map-slide-preview" class="map-slide-dialog-preview"></div>

            <div class="flex-row gap-md flex-wrap">
                <label class="awards-dialog-check">
                    <input type="checkbox" id="map-slide-show-labels" checked>
                    <span>Show location labels</span>
                </label>
                <label class="awards-dialog-check">
                    <input type="checkbox" id="map-slide-show-featured" checked>
                    <span>Show info card (when 1 location selected)</span>
                </label>
            </div>

            <div class="flex-row justify-end gap-sm mt-xs">
                <button type="button" id="btn-cancel-map-dialog" class="btn btn-secondary">Cancel</button>
                <button type="submit" id="btn-save-map-dialog" class="btn btn-primary" autofocus>Save Slide</button>
            </div>
        </form>
    </dialog>

    <!-- Org Chart Slide Settings Dialog -->
    <dialog id="org-chart-slide-dialog" class="kiosk-exit-dialog" aria-labelledby="org-chart-slide-dialog-title" closedby="any">
        <form id="org-chart-slide-form" class="awards-dialog-form flex-col gap-sm">
            <h2 id="org-chart-slide-dialog-title">Org Chart Slide Settings</h2>
            <input type="hidden" id="org-chart-slide-id">

            <label class="awards-dialog-label" for="org-chart-slide-select">Select Org Chart</label>
            <select id="org-chart-slide-select" class="awards-dialog-input" required></select>

            <label class="awards-dialog-label" for="org-chart-slide-title">Slide Title Override (Optional)</label>
            <input type="text" id="org-chart-slide-title" class="awards-dialog-input" placeholder="Leave blank to use Org Chart name">

            <div class="flex-row justify-end gap-sm mt-xs">
                <button type="button" id="btn-cancel-org-chart-dialog" class="btn btn-secondary">Cancel</button>
                <button type="submit" id="btn-save-org-chart-dialog" class="btn btn-primary" autofocus>Save Slide</button>
            </div>
        </form>
    </dialog>

    <!-- Flights Slide Settings Dialog -->
    <dialog id="flights-slide-dialog" class="kiosk-exit-dialog" aria-labelledby="flights-slide-dialog-title" closedby="any">
        <form id="flights-slide-form" class="awards-dialog-form flex-col gap-sm">
            <h2 id="flights-slide-dialog-title">Flights Slide Settings</h2>
            <input type="hidden" id="flights-slide-id">

            <label class="awards-dialog-label" for="flights-slide-title">Slide Title</label>
            <input type="text" id="flights-slide-title" class="awards-dialog-input" placeholder="e.g. Squadron Flights">

            <label class="awards-dialog-label" for="flights-slide-layout">Layout Mode</label>
            <select id="flights-slide-layout" class="awards-dialog-input">
                <option value="board">All Flights Board (Top / Left &amp; Right / Bottom)</option>
                <option value="per_flight">Split: One Flight per Page (best for portrait kiosks)</option>
            </select>

            <label class="awards-dialog-check">
                <input type="checkbox" id="flights-slide-show-counts" checked>
                <span>Show member counts</span>
            </label>

            <div class="flex-row justify-end gap-sm mt-xs">
                <button type="button" id="btn-cancel-flights-dialog" class="btn btn-secondary">Cancel</button>
                <button type="submit" id="btn-save-flights-dialog" class="btn btn-primary" autofocus>Save Slide</button>
            </div>
        </form>
    </dialog>

    <script src="https://cdn.jsdelivr.net/npm/quill@2.0.2/dist/quill.js"></script>
    <?php endif; ?>
    <dialog id="kiosk-exit-dialog" class="kiosk-exit-dialog" aria-labelledby="kiosk-exit-dialog-title" closedby="any">
        <div class="kiosk-dialog-body flex-col">
            <h2 id="kiosk-exit-dialog-title">Kiosk Mode</h2>
            <p id="kiosk-dialog-desc" class="kiosk-exit-desc">Choose how to manage kiosk mode on this device.</p>

            <div class="kiosk-accordion flex-col">
                <details id="kiosk-qr-details" class="kiosk-method-details" name="kiosk-auth-method" open>
                    <summary class="kiosk-method-summary">Approve with phone (QR code)</summary>
                    <div id="kiosk-qr-section" class="kiosk-qr-section flex-col align-center">
                        <div id="kiosk-qr-code" class="kiosk-qr-code flex-center" aria-label="Kiosk mode pairing QR code"></div>
                        <p id="kiosk-qr-status" class="kiosk-qr-status" role="status" aria-live="polite"></p>
                        <p id="kiosk-qr-localhost-hint" class="kiosk-qr-hint hidden"></p>
                        <button type="button" id="btn-refresh-kiosk-qr" class="btn btn-secondary hidden">Generate New QR Code</button>
                    </div>
                </details>

                <details id="kiosk-manual-login" class="kiosk-method-details" name="kiosk-auth-method">
                    <summary class="kiosk-method-summary">Sign in on this device</summary>
                    <form id="kiosk-exit-form" class="kiosk-exit-form flex-col" novalidate>
                        <label for="kiosk-exit-username" class="kiosk-exit-label">Username</label>
                        <input type="text" id="kiosk-exit-username" name="username" autocomplete="username" placeholder="Username" required>
                        <label for="kiosk-exit-password" class="kiosk-exit-label">Password</label>
                        <input type="password" id="kiosk-exit-password" name="password" autocomplete="current-password" placeholder="Password" required>
                        <p id="kiosk-exit-error" class="text-error kiosk-exit-error" role="alert"></p>
                        <div class="flex-row gap-sm kiosk-exit-actions">
                            <button type="submit" id="btn-confirm-kiosk-exit" class="btn btn-primary">Exit Kiosk Mode</button>
                        </div>
                    </form>
                </details>
            </div>

            <div class="flex-row gap-sm kiosk-dialog-footer">
                <button type="button" id="btn-reload-kiosk-page" class="btn btn-secondary">
                    <span class="material-symbols-outlined">refresh</span> Refresh Page
                </button>
                <button type="button" id="btn-cancel-kiosk-exit" class="btn btn-secondary" autofocus>Close</button>
            </div>
        </div>
    </dialog>
    <dialog id="map-location-detail-dialog" class="kiosk-exit-dialog map-detail-dialog" aria-labelledby="map-detail-title" closedby="any">
        <div class="flex-col gap-sm">
            <div class="flex-row align-center gap-sm">
                <div id="map-detail-logo-wrap"></div>
                <div class="min-w-0 flex-1">
                    <span id="map-detail-category" class="map-detail-category"></span>
                    <h2 id="map-detail-title" class="m-0"></h2>
                </div>
            </div>
            <div id="map-detail-description" class="map-detail-description"></div>
            <div class="flex-row justify-end">
                <button type="button" id="btn-close-map-detail" class="btn btn-secondary" autofocus>Close</button>
            </div>
        </div>
    </dialog>
    <script src="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js"></script>
    <script src="js/qrcode.min.js"></script>
    <?php if (!$isKiosk): ?>
    <script type="module" src="js/utils/image-editor.js?v=<?= file_exists(__DIR__ . '/../js/utils/image-editor.js') ? filemtime(__DIR__ . '/../js/utils/image-editor.js') : '1' ?>"></script>
    <?php endif; ?>
    <script type="module" src="js/display-board.js?v=<?= file_exists(__DIR__ . '/../js/display-board.js') ? filemtime(__DIR__ . '/../js/display-board.js') : '1' ?>"></script>
</body>
</html>
