<?php if (!defined('IN_ROUTER')) { die('Direct access not permitted'); } ?>
<?php
// admin.php
require_once 'api/config.php';
require_once 'api/utils.php';
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="csrf-token" content="<?= htmlspecialchars(getCsrfToken()) ?>">
    <title>Admin - Sqn Display Board</title>
    <link rel="icon" href="uploads/roundel.svg" type="image/svg+xml">
    <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined" rel="stylesheet" />
    <link href="https://cdn.jsdelivr.net/npm/quill@2.0.2/dist/quill.snow.css" rel="stylesheet">
    <link href="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css" rel="stylesheet">
    <link rel="stylesheet" href="css/core.css?v=<?= file_exists(__DIR__ . '/../css/core.css') ? filemtime(__DIR__ . '/../css/core.css') : '1' ?>">
    <link rel="stylesheet" href="css/components.css?v=<?= file_exists(__DIR__ . '/../css/components.css') ? filemtime(__DIR__ . '/../css/components.css') : '1' ?>">
    <link rel="stylesheet" href="css/pages/admin.css?v=<?= file_exists(__DIR__ . '/../css/pages/admin.css') ? filemtime(__DIR__ . '/../css/pages/admin.css') : '1' ?>">
</head>
<body>
    <?php
        $headerTitle = $isLoggedIn ? 'Admin' : 'Login';
        include 'components/header_swoosh.php';
    ?>

    <div class="admin-container" id="main-admin-container">
        <div id="login-section" class="login-box-centered hidden">
            <form id="login-form">
                <input type="text" id="username" placeholder="Username" required>
                <input type="password" id="password" placeholder="Password" required>
                <button class="btn btn-primary w-100" type="submit">Login</button>
            </form>
        </div>

        <div id="admin-section" class="hidden">
            <div class="flex-row justify-between align-center mb-md">
                <h2 class="m-0">Dashboard</h2>
                <button class="btn w-auto" id="btn-admin-logout" title="Logout"><span class="material-symbols-outlined">logout</span> Logout</button>
            </div>
            
            <div class="tabs">
                <button class="tab-btn active" data-target="tab-slides" id="tab-btn-slides">Slide Sets</button>
                <button class="tab-btn" data-target="tab-images" id="tab-btn-images">Images</button>
                <button class="tab-btn" data-target="tab-programme" id="tab-btn-programme">Programme Settings</button>
                <button class="tab-btn hidden" data-target="tab-awards" id="tab-btn-awards">Awards</button>
                <button class="tab-btn hidden" data-target="tab-squadron" id="tab-btn-squadron">Squadron</button>
                <button class="tab-btn" data-target="tab-settings" id="tab-btn-settings">System Settings</button>
                <button class="tab-btn hidden" data-target="tab-users" id="tab-btn-users">Users &amp; Access</button>
            </div>

            <div id="tab-slides" class="tab-content active">
                <form id="create-set-form" class="input-group input-group-adjacent">
                <button class="btn flex-shrink-0 w-auto" type="button" id="icon-picker-btn" popovertarget="icon-picker">
                    <span class="material-symbols-outlined" id="selected-icon-display">folder</span> Icon
                </button>
                
                <div id="icon-picker" popover>
                    <div class="icon-grid">
                        <!-- A selection of ~15 icons -->
                        <?php 
                        $icons = ['folder', 'star', 'flight', 'group', 'event', 'school', 'campaign', 'emoji_events', 'map', 'home', 'work', 'rocket', 'local_fire_department', 'military_tech', 'directions_car', 'explore'];
                        foreach($icons as $index => $icon): 
                        ?>
                        <input type="radio" name="new-set-icon" id="icon-<?php echo $icon; ?>" value="<?php echo $icon; ?>" class="icon-radio" <?php echo $index === 0 ? 'checked' : ''; ?>>
                        <label for="icon-<?php echo $icon; ?>" class="icon-label" title="<?php echo ucfirst(str_replace('_', ' ', $icon)); ?>">
                            <span class="material-symbols-outlined"><?php echo $icon; ?></span>
                        </label>
                        <?php endforeach; ?>
                    </div>
                </div>

                <input type="text" id="new-set-name" class="flex-grow-1" placeholder="New Slide Set Name" required>
                <button class="btn w-auto flex-shrink-0" type="submit" title="Create Set"><span class="material-symbols-outlined">add_circle</span> Create</button>
            </form>

            <div class="admin-header-row">
                <h3 class="m-0">Active Slide Sets</h3>
                <button class="btn w-auto" type="button" id="btn-reorder-sets" title="Reorder Sets"><span class="material-symbols-outlined">format_list_numbered</span> Reorder</button>
            </div>
            <div id="sets-list"></div>
            

            </div> <!-- End tab-slides -->

            <div id="tab-images" class="tab-content hidden">
                <div class="flex-row justify-between align-center mb-md">
                    <h3>Image Gallery</h3>
                    <div class="flex-row gap-sm">
                        <button class="btn btn-primary w-auto m-0" type="button" id="btn-open-gallery-upload-modal" title="Upload New Image">
                            <span class="material-symbols-outlined">upload</span> Upload Image
                        </button>
                        <button class="btn btn-primary w-auto m-0" id="btn-regen-thumbs" title="Generate missing thumbnails">
                            <span class="material-symbols-outlined">autorenew</span> Regenerate Thumbnails
                        </button>
                    </div>
                </div>
                
                <div class="input-group mb-sm">
                    <input type="text" id="admin-gallery-search" class="flex-grow-1" placeholder="Search by filename, title, or description...">
                    <button class="btn btn-primary w-auto" id="btn-admin-gallery-search" type="button" >Search</button>
                </div>
                
                <div class="mb-lg">
                    <strong class="text-sm text-muted mb-xs d-block">Filter by Tag:</strong>
                    <div id="admin-gallery-tag-filter" class="admin-gallery-tag-filter">
                        <!-- Tags inserted here -->
                    </div>
                </div>
                
                <div id="admin-gallery-grid" class="admin-gallery-grid">
                    <!-- Admin Images injected here -->
                </div>
                
                <div id="admin-gallery-pagination" class="flex-center gap-sm mt-md mb-lg">
                    <!-- Pagination goes here -->
                </div>
            </div> <!-- End tab-images -->

            <div id="tab-programme" class="tab-content hidden">
                <datalist id="brand-colors">
                    <!-- Logotype -->
                    <option value="#C60C30">Red</option>
                    <option value="#002F5F">Dark Blue</option>
                    <!-- Nav -->
                    <option value="#496C60">Nav 1</option>
                    <option value="#5482AB">Nav 2</option>
                    <option value="#51626F">Nav 3</option>
                    <!-- Accents -->
                    <option value="#E98300">Orange</option>
                    <option value="#FECB00">Yellow</option>
                    <option value="#0073CF">Bright Blue</option>
                    <!-- Supporting -->
                    <option value="#96A797">Support 1</option>
                    <option value="#879637">Support 2</option>
                    <option value="#90986B">Support 3</option>
                    <option value="#739ABC">Support 4</option>
                    <option value="#5E9CAE">Support 5</option>
                    <option value="#7D9AAA">Support 6</option>
                    <option value="#5E6A71">Support 7</option>
                    <option value="#89687C">Support 8</option>
                    <option value="#773141">Support 9</option>
                </datalist>

                <div class="flex-row justify-between align-center flex-wrap gap-sm mb-md">
                    <h3 class="m-0">Programme Settings</h3>
                    <div class="flex-row align-center gap-xs flex-wrap">
                        <button class="btn btn-secondary w-auto m-0" type="button" id="btn-export-programme" title="Export Programme Data">
                            <span class="material-symbols-outlined">download</span> Export
                        </button>
                        <button class="btn btn-secondary w-auto m-0" type="button" id="btn-import-programme" title="Import Programme Data">
                            <span class="material-symbols-outlined">upload</span> Import
                        </button>
                        <button class="btn btn-primary w-auto m-0" id="btn-save-programme" title="Save Settings">
                            <span class="material-symbols-outlined">save</span> Save Settings
                        </button>
                    </div>
                </div>
                
                <div class="tabs mb-lg">
                    <button class="sub-tab-btn active" data-subtarget="subtab-uniforms">Uniforms</button>
                    <button class="sub-tab-btn" data-subtarget="subtab-activities">Activity Types</button>
                    <button class="sub-tab-btn" data-subtarget="subtab-classifications">Classifications</button>
                    <button class="sub-tab-btn" data-subtarget="subtab-parades">Parade Nights</button>
                    <button class="sub-tab-btn" data-subtarget="subtab-staff">Staff</button>
                    <button class="sub-tab-btn" data-subtarget="subtab-ncos">NCOs</button>
                </div>

                <div id="subtab-uniforms" class="sub-tab-content">
                    <div id="uniforms-list" class="mb-sm"></div>
                    <div class="input-group input-group-adjacent">
                        <input type="color" id="new-uniform-color" value="#002F5F" list="brand-colors" class="admin-color-picker">
                        <input type="text" id="new-uniform-name" placeholder="Uniform Name" class="flex-grow-1 admin-input-btn-h">
                        <button class="btn btn-icon admin-input-btn-h" type="button" id="btn-add-uniform"><span class="material-symbols-outlined">add</span></button>
                    </div>
                </div>

                <div id="subtab-activities" class="sub-tab-content hidden">
                    <div id="activity-list" class="mb-sm"></div>
                    <div class="input-group input-group-adjacent">
                        <input type="color" id="new-activity-color" value="#879637" list="brand-colors" class="admin-color-picker">
                        <input type="text" id="new-activity-name" placeholder="Activity Name" class="flex-grow-1 admin-input-btn-h">
                        <button class="btn btn-icon admin-input-btn-h" type="button" id="btn-add-activity"><span class="material-symbols-outlined">add</span></button>
                    </div>
                </div>
                
                <div id="subtab-classifications" class="sub-tab-content hidden">
                    <div id="classifications-list" class="mb-sm"></div>
                    <div class="input-group input-group-adjacent">
                        <input type="text" id="new-classification-name" placeholder="Classification (e.g. Leading)" class="flex-grow-1">
                        <button class="btn btn-icon w-auto" type="button" id="btn-add-classification"><span class="material-symbols-outlined">add</span></button>
                    </div>
                </div>
                
                <div id="subtab-parades" class="sub-tab-content hidden">
                    <p class="text-sm text-muted mb-sm">Select the days your squadron parades.</p>
                    <div id="parade-nights-list" class="mb-sm admin-gallery-grid"></div>
                </div>

                <div id="subtab-staff" class="sub-tab-content hidden">
                    <div id="staff-manager-container"></div>
                </div>

                <!-- NCO Sub-Tab -->
                <div id="subtab-ncos" class="sub-tab-content hidden">
                    <div id="nco-manager-container"></div>
                </div>
            </div> <!-- End tab-programme -->

            <!-- Awards Tab -->
            <div id="tab-awards" class="tab-content hidden">
                <div class="flex-row justify-between align-center flex-wrap gap-sm mb-md">
                    <div>
                        <h3 class="m-0">Cadet Awards</h3>
                        <p id="awards-sync-status" class="text-sm text-muted m-0">No Dashy CSV imported yet.</p>
                    </div>
                    <button class="btn btn-secondary w-auto m-0" type="button" id="btn-clear-dashy-awards" title="Clear Dashy Imported Awards">
                        <span class="material-symbols-outlined">delete_sweep</span> Clear Dashy Data
                    </button>
                </div>

                <!-- Dashy CSV Import Card -->
                <section class="awards-admin-card mb-lg" aria-labelledby="awards-import-heading">
                    <div class="flex-row justify-between align-center flex-wrap gap-sm mb-sm">
                        <h4 id="awards-import-heading" class="m-0">Import from Dashy! CSV</h4>
                        <div class="awards-import-mode-wrap">
                            <label for="awards-import-mode" class="text-sm font-bold m-0">Sync Mode</label>
                            <select id="awards-import-mode" class="m-0">
                                <option value="sync_categories">Sync Imported Categories (Keep Manual)</option>
                                <option value="merge">Merge / Add Only</option>
                                <option value="replace_all_dashy">Replace All Dashy Data</option>
                            </select>
                        </div>
                    </div>
                    <p class="text-sm text-muted mb-sm">
                        CIN, Unit, and full forenames are stripped in your browser before uploading. Only <strong>Rank + Initial + Surname</strong> and a one-way cadet key are saved.
                    </p>

                    <label for="awards-csv-input" id="awards-csv-dropzone" class="awards-dropzone" tabindex="0">
                        <span class="material-symbols-outlined awards-dropzone-icon">upload_file</span>
                        <span class="awards-dropzone-title">Drop your Dashy! CSV export(s) here, or click to browse</span>
                        <span class="text-sm text-muted">Drop a PTS Awards List, a Cadet Matrix, or both together — safe in any order</span>
                        <input type="file" id="awards-csv-input" accept=".csv,text/csv" multiple class="awards-file-input">
                    </label>

                    <div id="awards-import-preview" class="awards-import-preview hidden mt-md">
                        <div id="awards-import-summary" class="awards-preview-stats mb-sm"></div>
                        <div id="awards-assume-date-wrap" class="awards-assume-date-opt hidden mb-sm">
                            <label class="flex-row align-center gap-xs text-sm cursor-pointer m-0">
                                <input type="checkbox" id="awards-assume-date" class="w-auto m-0">
                                <span>Assume today's date for newly detected undated awards (existing exact dates are always kept)</span>
                            </label>
                        </div>
                        <div tabindex="0" role="region" aria-label="CSV import sample preview" class="admin-table-container awards-table-scroll mb-sm">
                            <table class="admin-table">
                                <thead>
                                    <tr>
                                        <th scope="col">Cadet</th>
                                        <th scope="col">Category</th>
                                        <th scope="col">Badge / Level</th>
                                        <th scope="col">Date Awarded</th>
                                    </tr>
                                </thead>
                                <tbody id="awards-preview-tbody"></tbody>
                            </table>
                        </div>
                        <div class="flex-row justify-end gap-sm">
                            <button class="btn btn-secondary w-auto m-0" type="button" id="btn-cancel-awards-import">Cancel</button>
                            <button class="btn btn-primary w-auto m-0" type="button" id="btn-confirm-awards-import">
                                <span class="material-symbols-outlined">cloud_upload</span> Import Awards
                            </button>
                        </div>
                    </div>
                </section>

                <!-- Manual Award Entry Card -->
                <section class="awards-admin-card mb-lg" aria-labelledby="awards-manual-heading">
                    <h4 id="awards-manual-heading" class="m-0 mb-sm">Add Manual Award</h4>
                    <form id="manual-award-form" class="awards-manual-grid m-0">
                        <div>
                            <label for="manual-award-rank" class="text-sm font-bold">Rank</label>
                            <select id="manual-award-rank" required>
                                <option value="Cdt">Cdt</option>
                                <option value="L/Cpl">L/Cpl</option>
                                <option value="Cpl">Cpl</option>
                                <option value="Sgt">Sgt</option>
                                <option value="FS">FS</option>
                                <option value="CWO">CWO</option>
                            </select>
                        </div>
                        <div>
                            <label for="manual-award-name" class="text-sm font-bold">Cadet (Initial. Surname)</label>
                            <input type="text" id="manual-award-name" placeholder="e.g. A. Major" required>
                        </div>
                        <div>
                            <label for="manual-award-category" class="text-sm font-bold">Category</label>
                            <select id="manual-award-category" required></select>
                        </div>
                        <div>
                            <label for="manual-award-level" class="text-sm font-bold">Level / Badge</label>
                            <select id="manual-award-level"></select>
                            <input type="text" id="manual-award-custom-level" class="hidden mt-xs" placeholder="e.g. Cadet of the Month">
                        </div>
                        <div>
                            <label for="manual-award-date" class="text-sm font-bold">Date Awarded</label>
                            <input type="date" id="manual-award-date" required>
                        </div>
                        <div class="awards-manual-submit">
                            <button class="btn btn-primary w-100 m-0" type="submit">
                                <span class="material-symbols-outlined">add</span> Add Award
                            </button>
                        </div>
                    </form>
                </section>

                <!-- Stored Awards Table -->
                <section class="awards-admin-card" aria-labelledby="awards-table-heading">
                    <div class="flex-row justify-between align-center flex-wrap gap-sm mb-sm">
                        <h4 id="awards-table-heading" class="m-0">Stored Awards (<span id="awards-total-count">0</span>)</h4>
                    </div>
                    <div class="awards-filter-row mb-md">
                        <select id="awards-filter-category" aria-label="Filter by category">
                            <option value="all">All Categories</option>
                        </select>
                        <select id="awards-filter-timeline" aria-label="Filter by timeline">
                            <option value="all">All Dates</option>
                            <option value="1m">Last 1 Month</option>
                            <option value="3m">Last 3 Months</option>
                            <option value="6m">Last 6 Months</option>
                        </select>
                        <select id="awards-filter-source" aria-label="Filter by source">
                            <option value="all">All Sources</option>
                            <option value="dashy">Dashy CSV</option>
                            <option value="manual">Manual</option>
                        </select>
                        <input type="search" id="awards-filter-search" placeholder="Search cadet or badge..." aria-label="Search stored awards">
                    </div>

                    <div tabindex="0" role="region" aria-labelledby="awards-table-heading" class="admin-table-container awards-table-scroll">
                        <table class="admin-table awards-admin-table">
                            <thead>
                                <tr>
                                    <th scope="col">Badge</th>
                                    <th scope="col">Cadet</th>
                                    <th scope="col">Category</th>
                                    <th scope="col">Level</th>
                                    <th scope="col">Date Awarded</th>
                                    <th scope="col">Source</th>
                                    <th scope="col" class="center">Actions</th>
                                </tr>
                            </thead>
                            <tbody id="awards-admin-tbody"></tbody>
                        </table>
                    </div>
                    <div id="awards-admin-pagination" class="flex-center gap-sm mt-md"></div>
                </section>
            </div> <!-- End tab-awards -->

            <!-- Squadron Tab (Map Locations, Org Charts, Flights) -->
            <div id="tab-squadron" class="tab-content hidden">
                <div class="tabs mb-lg">
                    <button class="sub-tab-btn hidden" data-subtarget="subtab-map-locations" id="subtab-btn-map-locations">Map Locations</button>
                    <button class="sub-tab-btn hidden" data-subtarget="subtab-org-charts" id="subtab-btn-org-charts">Org Charts</button>
                    <button class="sub-tab-btn hidden" data-subtarget="subtab-flights" id="subtab-btn-flights">Flights</button>
                </div>

                <div id="subtab-map-locations" class="sub-tab-content hidden">
                    <div class="squadron-admin-grid">
                        <form id="map-loc-form" class="admin-form-card flex-col gap-sm">
                            <h3 id="map-loc-form-title" class="m-0">Add Map Location</h3>
                            <input type="hidden" id="map-loc-id">
                            <input type="hidden" id="map-loc-existing-logo">

                            <div class="admin-form-grid admin-form-grid--2col">
                                <label>
                                    <span class="text-sm font-bold">Location Name</span>
                                    <input type="text" id="map-loc-name" required placeholder="e.g. 2459 (Poulton-le-Fylde) Sqn or RAF Cosford">
                                </label>
                                <label>
                                    <span class="text-sm font-bold">Short Badge Label</span>
                                    <input type="text" id="map-loc-short-label" placeholder="e.g. 2459">
                                </label>
                            </div>

                            <div class="admin-form-grid admin-form-grid--3col">
                                <label>
                                    <span class="text-sm font-bold">Category</span>
                                    <select id="map-loc-category">
                                        <option value="Squadron">Squadron</option>
                                        <option value="RAF Station">RAF Station</option>
                                        <option value="Training Centre">Training Centre</option>
                                        <option value="Other">Other</option>
                                    </select>
                                </label>
                                <label>
                                    <span class="text-sm font-bold">Order</span>
                                    <input type="number" id="map-loc-sort-order" value="0" min="0" max="999">
                                </label>
                                <label class="admin-checkbox-field" for="map-loc-is-home">
                                    <input type="checkbox" id="map-loc-is-home" class="w-auto m-0">
                                    <span class="text-sm font-bold">Home Location</span>
                                </label>
                            </div>

                            <div>
                                <span class="text-sm font-bold d-block mb-xs">Badge / Logo (Optional)</span>
                                <div class="admin-file-upload-row">
                                    <label class="btn btn-secondary w-auto m-0" for="map-loc-logo-file">
                                        <span class="material-symbols-outlined">upload</span> Choose Logo
                                        <input type="file" id="map-loc-logo-file" accept="image/*" class="hidden">
                                    </label>
                                    <span id="map-loc-logo-filename" class="text-xs text-muted">No file chosen</span>
                                </div>
                                <div id="map-loc-logo-preview" class="flex-row align-center gap-sm mt-xs hidden"></div>
                            </div>

                            <div>
                                <span class="text-sm font-bold d-block mb-xs">Find on Map (UK Postcode or Address, or click map)</span>
                                <div class="admin-form-grid admin-form-grid--search mb-xs">
                                    <input type="text" id="map-loc-search" placeholder="e.g. FY6 7HJ or RAF Cranwell">
                                    <button type="button" id="btn-map-loc-search" class="btn btn-secondary w-auto">Find</button>
                                </div>
                                <div id="admin-map-picker" class="admin-map-picker"></div>
                                <div class="admin-form-grid admin-form-grid--2col mt-xs">
                                    <label>
                                        <span class="text-xs text-muted">Latitude</span>
                                        <input type="number" step="0.000001" id="map-loc-lat" required placeholder="53.845">
                                    </label>
                                    <label>
                                        <span class="text-xs text-muted">Longitude</span>
                                        <input type="number" step="0.000001" id="map-loc-lng" required placeholder="-2.990">
                                    </label>
                                </div>
                            </div>

                            <div>
                                <span class="text-sm font-bold d-block mb-xs">Description (Optional)</span>
                                <div id="map-loc-desc-editor" class="squadron-quill-editor"></div>
                            </div>

                            <div class="flex-row justify-end gap-sm mt-xs">
                                <button type="button" id="btn-cancel-map-loc" class="btn btn-secondary w-auto m-0 hidden">Cancel</button>
                                <button type="submit" class="btn btn-primary w-auto m-0">Save Location</button>
                            </div>
                        </form>

                        <div class="admin-form-card flex-col gap-sm">
                            <div class="flex-row justify-between align-center flex-wrap gap-sm">
                                <h3 class="m-0">Saved Locations</h3>
                                <div class="flex-row align-center gap-xs flex-wrap">
                                    <select id="map-loc-filter-category" class="w-auto m-0">
                                        <option value="all">All Categories</option>
                                        <option value="Squadron">Squadron</option>
                                        <option value="RAF Station">RAF Station</option>
                                        <option value="Training Centre">Training Centre</option>
                                        <option value="Other">Other</option>
                                    </select>
                                    <button type="button" id="btn-export-map-locations" class="btn btn-sm btn-secondary w-auto m-0" title="Export Map Locations">
                                        <span class="material-symbols-outlined">download</span> Export
                                    </button>
                                    <button type="button" id="btn-import-map-locations" class="btn btn-sm btn-secondary w-auto m-0" title="Import Map Locations">
                                        <span class="material-symbols-outlined">upload</span> Import
                                    </button>
                                </div>
                            </div>
                            <div id="map-loc-list" class="flex-col gap-xs"></div>
                        </div>
                    </div>
                </div>

                <div id="subtab-org-charts" class="sub-tab-content hidden">
                    <datalist id="org-rank-datalist">
                        <option value="Wg Cdr"></option>
                        <option value="Sqn Ldr"></option>
                        <option value="Flt Lt"></option>
                        <option value="Fg Off"></option>
                        <option value="Plt Off"></option>
                        <option value="WO"></option>
                        <option value="CI"></option>
                        <option value="CWO"></option>
                        <option value="FS"></option>
                        <option value="Sgt"></option>
                        <option value="Cpl"></option>
                        <option value="Cdt"></option>
                    </datalist>
                    <div id="org-charts-list-view" class="admin-form-card flex-col gap-sm">
                        <div class="flex-row justify-between align-center flex-wrap gap-sm">
                            <h3 class="m-0">Saved Org Charts</h3>
                            <div class="flex-row align-center gap-xs flex-wrap">
                                <button type="button" id="btn-export-all-org-charts" class="btn btn-secondary w-auto m-0" title="Export All Org Charts">
                                    <span class="material-symbols-outlined">download</span> Export All
                                </button>
                                <button type="button" id="btn-import-org-charts" class="btn btn-secondary w-auto m-0" title="Import Org Charts">
                                    <span class="material-symbols-outlined">upload</span> Import
                                </button>
                                <button type="button" id="btn-new-org-chart" class="btn btn-primary w-auto m-0">
                                    <span class="material-symbols-outlined">add</span> New Org Chart
                                </button>
                            </div>
                        </div>
                        <div id="org-charts-list" class="flex-col gap-sm"></div>
                    </div>

                    <div id="org-chart-editor-view" class="hidden">
                        <form id="org-chart-form" class="admin-form-card flex-col gap-md">
                            <div class="flex-row justify-between align-center flex-wrap gap-sm">
                                <div class="flex-row align-center gap-sm flex-wrap">
                                    <button type="button" id="btn-back-org-charts" class="btn btn-secondary w-auto m-0">
                                        <span class="material-symbols-outlined">arrow_back</span> Back to Org Charts
                                    </button>
                                    <h3 id="org-chart-form-title" class="m-0">Create Org Chart</h3>
                                    <span id="org-chart-save-status" class="squadron-pill hidden">Unsaved changes</span>
                                </div>
                                <button type="submit" class="btn btn-primary w-auto m-0">
                                    <span class="material-symbols-outlined">save</span> Save Chart
                                </button>
                            </div>

                            <div class="admin-form-grid admin-form-grid--2col">
                                <label>
                                    <span class="text-sm font-bold">Chart Name</span>
                                    <input type="text" id="org-chart-name" required placeholder="e.g. Squadron Staff, Cadet NCO Team, Wing Staff">
                                </label>
                                <label>
                                    <span class="text-sm font-bold">Subtitle (Optional)</span>
                                    <input type="text" id="org-chart-subtitle" placeholder="e.g. 2459 (Poulton-le-Fylde) Squadron">
                                </label>
                            </div>

                            <div class="flex-row justify-between align-center mt-xs">
                                <span class="text-sm font-bold">Hierarchy Tiers</span>
                                <button type="button" id="btn-add-org-tier" class="btn btn-sm btn-secondary w-auto m-0">+ Add Tier</button>
                            </div>
                            <div id="org-tiers-editor" class="flex-col gap-md"></div>

                            <div class="flex-row justify-end gap-sm mt-xs">
                                <button type="button" id="btn-cancel-org-chart" class="btn btn-secondary w-auto m-0">Back to List</button>
                                <button type="submit" class="btn btn-primary w-auto m-0">
                                    <span class="material-symbols-outlined">save</span> Save Chart
                                </button>
                            </div>
                        </form>
                    </div>
                </div>

                <div id="subtab-flights" class="sub-tab-content hidden">
                    <form id="flight-edit-form" class="admin-form-card mb-lg flex-col gap-sm">
                        <div class="flex-row justify-between align-center flex-wrap gap-sm">
                            <h3 id="flight-form-title" class="m-0">Add Flight / Group</h3>
                            <div class="flex-row align-center gap-xs flex-wrap">
                                <button type="button" id="btn-export-flights" class="btn btn-sm btn-secondary w-auto m-0" title="Export Flight Lists">
                                    <span class="material-symbols-outlined">download</span> Export
                                </button>
                                <button type="button" id="btn-import-flights" class="btn btn-sm btn-secondary w-auto m-0" title="Import Flight Lists">
                                    <span class="material-symbols-outlined">upload</span> Import
                                </button>
                            </div>
                        </div>
                        <input type="hidden" id="flight-edit-id">
                        <div class="admin-form-grid admin-form-grid--flight">
                            <label>
                                <span class="text-sm font-bold">Flight / Group Name</span>
                                <input type="text" id="flight-edit-name" required placeholder="e.g. SNCO Team, Tornado, Typhoon, Lightning">
                            </label>
                            <label>
                                <span class="text-sm font-bold">Board Position</span>
                                <select id="flight-edit-position">
                                    <option value="top">Top (Full Width)</option>
                                    <option value="left" selected>Left Column</option>
                                    <option value="right">Right Column</option>
                                    <option value="bottom">Bottom (Full Width)</option>
                                </select>
                            </label>
                            <label>
                                <span class="text-sm font-bold">Accent</span>
                                <select id="flight-edit-accent">
                                    <option value="gold">Gold</option>
                                    <option value="deep-blue" selected>Deep Blue</option>
                                    <option value="light-blue">Light Blue</option>
                                    <option value="red">Red</option>
                                </select>
                            </label>
                            <label>
                                <span class="text-sm font-bold">Order</span>
                                <input type="number" id="flight-edit-order" value="0" min="0" max="99">
                            </label>
                            <div class="flex-row gap-xs align-center">
                                <button type="button" id="btn-cancel-flight-edit" class="btn btn-secondary w-auto m-0 hidden">Cancel</button>
                                <button type="submit" class="btn btn-primary w-auto m-0">Save Flight</button>
                            </div>
                        </div>
                    </form>
                    <div id="flights-admin-cards" class="flex-col gap-lg"></div>
                </div>
            </div> <!-- End tab-squadron -->

            <!-- Settings Tab -->
            <div id="tab-settings" class="tab-content hidden">
                <div class="tabs mb-lg">
                    <button class="sub-tab-btn active" data-subtarget="subtab-display-board">Display Board Settings</button>
                    <button class="sub-tab-btn" data-subtarget="subtab-menu-order">Menu Order Settings</button>
                </div>
                
                <div id="subtab-display-board" class="sub-tab-content">
                    <div class="mb-lg">
                        <h3 class="mb-sm">Display Board Settings</h3>
                        <div class="set-item mb-md flex-col items-start">
                            <label for="global-sidebar-text" class="mb-xs font-bold">Sidebar Text</label>
                            <input type="text" id="global-sidebar-text" class="mb-md w-full max-w-sm" placeholder="2459 Squadron">

                            <label for="global-slide-speed" class="mb-xs font-bold">Slide Duration (seconds)</label>
                            <input type="number" id="global-slide-speed" class="mb-md w-full max-w-sm" min="1" max="60" value="10">

                            <button class="btn btn-primary" type="button" id="btn-save-global-settings">Save Display Settings</button>
                        </div>
                    </div>

                    <div id="device-kiosk-settings-card" class="mb-lg hidden">
                        <h3 class="mb-sm">Device Kiosk Mode</h3>
                        <div class="set-item mb-md flex-col items-start gap-sm">
                            <p class="text-sm text-muted m-0">Lock this browser into slideshow-only Display Board mode using local device storage when the kiosk URL cannot be changed. To exit later on this device, tap the squadron logo 5 times and sign in.</p>
                            <div class="flex-row align-center gap-sm mt-xs">
                                <span class="font-bold text-sm">Status on this device:</span>
                                <span id="device-kiosk-status-badge" class="device-kiosk-badge" data-active="false">Inactive</span>
                            </div>
                            <button class="btn btn-primary mt-xs" type="button" id="btn-toggle-device-kiosk">
                                <span class="material-symbols-outlined">tv</span> Enable Kiosk Mode on This Device
                            </button>
                        </div>
                    </div>
                </div>

                <div id="subtab-menu-order" class="sub-tab-content hidden">
                    <div class="mb-lg">
                        <h3 class="mb-sm">Menu Order Settings</h3>
                        <div class="set-item mb-md flex-col items-start">
                            <p class="mb-sm text-sm">Drag and drop the items below to reorder the sidebar menu.</p>
                            <div id="menu-order-manager-container" class="w-full max-w-sm mb-sm">
                                <!-- Populated by JS -->
                            </div>
                            <p class="text-sm text-muted mb-sm max-w-sm">The <strong>Initial Page</strong> is the first page shown when the display board launches.</p>
                            <button class="btn btn-primary" type="button" id="btn-save-menu-order">Save Menu Order</button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Users Tab -->
            <div id="tab-users" class="tab-content hidden">
                <div class="tabs mb-lg">
                    <button class="sub-tab-btn active" data-subtarget="subtab-user-list">Manage Users</button>
                    <button class="sub-tab-btn hidden" data-subtarget="subtab-role-list" id="subtab-btn-roles">Manage Roles</button>
                </div>
                
                <div id="subtab-user-list" class="sub-tab-content">
                    <div class="mb-lg">
                        <div class="flex-row justify-between align-center mb-sm">
                            <h3 class="m-0">User Management</h3>
                            <button class="btn btn-primary w-auto m-0" id="btn-add-user" title="Add User">
                                <span class="material-symbols-outlined">add</span> Add User
                            </button>
                        </div>
                        <div class="admin-table-container">
                            <table class="w-100 admin-table">
                                <thead>
                                    <tr  >
                                        <th class="p-sm">ID</th>
                                        <th class="p-sm">Username</th>
                                        <th class="p-sm">Display Name</th>
                                        <th class="p-sm">Status</th>
                                        <th class="p-sm">Role</th>
                                        <th class="p-sm">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="users-table-body">
                                    <!-- Users injected here -->
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                <div id="subtab-role-list" class="sub-tab-content hidden">
                    <div class="flex-row justify-between align-center mb-md">
                        <h3 id="roles-table-heading" class="m-0">Role Capabilities</h3>
                        <button class="btn btn-primary w-auto m-0" id="btn-save-roles" title="Save Roles">
                            <span class="material-symbols-outlined">save</span> Save Roles
                        </button>
                    </div>
                    <div class="admin-table-container" tabindex="0" role="region" aria-labelledby="roles-table-heading">
                        <table class="w-100 admin-table roles-capabilities-table">
                            <thead>
                                <tr id="roles-table-head">
                                    <!-- Dynamic headers -->
                                </tr>
                            </thead>
                            <tbody id="roles-table-body">
                                <!-- Roles injected here -->
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

        </div>
    </div>
    <?php include 'components/image_editor.php'; ?>

    <!-- Reorder Sets Modal -->
    <dialog id="reorder-sets-modal" class="modal" closedby="any" aria-label="Reorder Sets">
        <div class="modal-content modal-md flex-col">
            <h2>Reorder Sets</h2>
            <p class="text-sm text-muted mb-md">Drag and drop to reorder the sets.</p>
            <div id="reorder-sets-list" class="flex-col gap-xs mb-lg reorder-list-container">
                <!-- Reorder items injected here -->
            </div>
            <div class="flex-row justify-end gap-sm">
                <button class="btn btn-secondary" type="button" id="btn-close-reorder-sets">Cancel</button>
                <button class="btn btn-primary" type="button" id="btn-save-reorder-sets">Save Order</button>
            </div>
        </div>
    </dialog>

    <!-- Add User Modal -->
    <dialog id="add-user-modal" class="modal" closedby="any" aria-label="Add New User">
        <div class="modal-content max-w-sm">
            <h2>Add New User</h2>
            <form id="add-user-form">
                <label for="add-user-username" class="mb-xs font-bold d-block">Username</label>
                <input type="text" id="add-user-username" placeholder="Username" class="w-full mb-md" required>
                
                <label for="add-user-display" class="mb-xs font-bold d-block">Display Name</label>
                <input type="text" id="add-user-display" placeholder="Display Name" class="w-full mb-md">

                <label for="add-user-password" class="mb-xs font-bold d-block">Password</label>
                <input type="password" id="add-user-password" placeholder="Password" class="w-full mb-md" required>
                
                <label for="add-user-role" class="mb-xs font-bold d-block">Role</label>
                <select id="add-user-role" class="w-full mb-md">
                    <!-- Options injected here -->
                </select>

                <div class="flex-row justify-end gap-sm">
                    <button class="btn btn-secondary" type="button" id="btn-close-add-user">Cancel</button>
                    <button class="btn btn-primary" type="submit">Add User</button>
                </div>
            </form>
        </div>
    </dialog>

    <!-- Admin Change User Password Modal -->
    <dialog id="admin-change-password-modal" class="modal" closedby="any" aria-label="Change User Password">
        <div class="modal-content max-w-sm">
            <h2>Change User Password</h2>
            <p id="change-password-username-display" class="mb-md font-bold"></p>
            <form id="admin-change-password-form">
                <input type="hidden" id="change-password-user-id">
                
                <label for="admin-new-password" class="mb-xs font-bold d-block">New Password</label>
                <input type="password" id="admin-new-password" placeholder="New Password" class="w-full mb-md" required>
                
                <label for="admin-confirm-password" class="mb-xs font-bold d-block">Confirm Password</label>
                <input type="password" id="admin-confirm-password" placeholder="Confirm Password" class="w-full mb-md" required>
                
                <div class="flex-row justify-end gap-sm">
                    <button class="btn btn-secondary" type="button" id="btn-close-admin-change-password">Cancel</button>
                    <button class="btn btn-primary" type="submit">Update Password</button>
                </div>
            </form>
        </div>
    </dialog>

    <!-- Programme Item Rename Confirmation Dialog -->
    <dialog id="programme-rename-dialog" class="programme-rename-dialog" aria-labelledby="programme-rename-dialog-title" closedby="any">
        <form method="dialog" id="programme-rename-form" class="programme-rename-form">
            <h2 id="programme-rename-dialog-title" class="m-0 mb-sm">Save Change</h2>
            <div id="programme-rename-summary" class="rename-summary mb-md"></div>
            <label class="rename-propagate-option mb-md" for="programme-rename-update-upcoming">
                <input type="checkbox" id="programme-rename-update-upcoming" name="update_upcoming">
                <span class="rename-propagate-copy">
                    <strong>Also update upcoming parade nights</strong>
                    <span id="programme-rename-upcoming-hint" class="text-sm text-muted d-block">Checking upcoming parade nights...</span>
                </span>
            </label>
            <div class="flex-row justify-end gap-sm">
                <button class="btn btn-secondary" type="submit" value="cancel">Cancel</button>
                <button class="btn btn-primary" type="submit" value="save" id="btn-confirm-programme-rename" autofocus>Save Change</button>
            </div>
        </form>
    </dialog>

    <!-- Role Deletion Confirmation Dialog -->
    <dialog id="role-delete-dialog" class="programme-rename-dialog role-delete-dialog" aria-labelledby="role-delete-dialog-title" closedby="any">
        <form method="dialog" id="role-delete-form" class="programme-rename-form">
            <h2 id="role-delete-dialog-title" class="m-0 mb-sm">Delete Role</h2>
            <p id="role-delete-message" class="mb-md"></p>
            <div class="flex-row justify-end gap-sm">
                <button class="btn btn-secondary" type="submit" value="cancel" autofocus>Cancel</button>
                <button class="btn btn-primary btn-danger" type="submit" value="delete" id="btn-confirm-role-delete">Delete Role</button>
            </div>
        </form>
    </dialog>

    <!-- Clear Dashy Awards Confirmation Dialog -->
    <dialog id="awards-clear-dialog" class="programme-rename-dialog" aria-labelledby="awards-clear-dialog-title" closedby="any">
        <form method="dialog" id="awards-clear-form" class="programme-rename-form">
            <h2 id="awards-clear-dialog-title" class="m-0 mb-sm">Clear Dashy Awards?</h2>
            <p class="mb-md">This removes all awards imported from Dashy! CSV files. Any manually added awards will be preserved.</p>
            <div class="flex-row justify-end gap-sm">
                <button class="btn btn-secondary" type="submit" value="cancel" autofocus>Cancel</button>
                <button class="btn btn-primary btn-danger" type="submit" value="clear" id="btn-confirm-awards-clear">Clear Dashy Data</button>
            </div>
        </form>
    </dialog>

    <!-- Shared Data Import Dialog -->
    <dialog id="data-import-dialog" class="programme-rename-dialog data-import-dialog" aria-labelledby="data-import-dialog-title" closedby="any">
        <div class="programme-rename-form flex-col gap-sm">
            <h2 id="data-import-dialog-title" class="m-0">Import Data</h2>
            <p id="data-import-dialog-desc" class="text-sm text-muted m-0">Choose a JSON file exported from Air Cadet Displayboard.</p>

            <div class="data-import-file-row">
                <input type="file" id="data-import-file" accept=".json,.zip,application/json,application/zip" class="m-0">
            </div>

            <div id="data-import-examples" class="data-import-examples hidden">
                <div class="data-import-examples-header">
                    <span class="text-sm font-bold">Or choose an example file</span>
                    <span class="text-xs text-muted">from <code>example_data/</code></span>
                </div>
                <div id="data-import-examples-list" class="data-import-examples-list" role="list"></div>
            </div>

            <div id="data-import-preview" class="data-import-preview hidden"></div>
            <div id="data-import-error" class="data-import-error hidden" role="alert"></div>

            <div id="data-import-programme-sections" class="data-import-sections hidden">
                <strong class="text-sm">Sections to import</strong>
                <label>
                    <input type="checkbox" id="data-import-sec-config" checked>
                    <span>Programme settings (uniforms, activity types, classifications, parade nights, staff)</span>
                </label>
                <label>
                    <input type="checkbox" id="data-import-sec-ncos" checked>
                    <span>Duty NCOs</span>
                </label>
                <label>
                    <input type="checkbox" id="data-import-sec-months" checked>
                    <span>Monthly schedules</span>
                </label>
            </div>

            <label class="flex-col gap-xs m-0">
                <span class="text-sm font-bold">Import Mode</span>
                <select id="data-import-mode" class="m-0"></select>
            </label>

            <div id="data-import-replace-warning" class="data-import-warning hidden" role="note">
                <strong>Warning:</strong> Replace All deletes existing records for this element before importing the file.
            </div>

            <div class="flex-row justify-end gap-sm mt-xs">
                <button class="btn btn-secondary w-auto m-0" type="button" id="btn-cancel-data-import">Cancel</button>
                <button class="btn btn-primary w-auto m-0" type="button" id="btn-confirm-data-import" disabled>
                    <span class="material-symbols-outlined">upload</span> Import
                </button>
            </div>
        </div>
    </dialog>

    <?php include 'components/menu.php'; ?>

    <script src="https://cdn.jsdelivr.net/npm/quill@2.0.2/dist/quill.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js"></script>
    <script type="module" src="js/utils/image-editor.js?v=<?= file_exists(__DIR__ . '/../js/utils/image-editor.js') ? filemtime(__DIR__ . '/../js/utils/image-editor.js') : '1' ?>"></script>
    <script type="module" src="js/admin.js?v=<?= file_exists(__DIR__ . '/../js/admin.js') ? filemtime(__DIR__ . '/../js/admin.js') : '1' ?>"></script>
</body>
</html>
