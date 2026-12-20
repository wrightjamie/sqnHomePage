<?php if (!defined('IN_ROUTER')) { die('Direct access not permitted'); } ?>
<?php


require_once 'api/config.php';
require_once 'api/utils.php';

requirePagePermission($pdo, 'view_programme');
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="csrf-token" content="<?= htmlspecialchars(getCsrfToken()) ?>">
    <title>Training Programme</title>
    <?php $kioskGuardMode = 'redirect'; include 'components/kiosk_guard.php'; ?>
    <link rel="icon" href="uploads/roundel.svg" type="image/svg+xml">
    <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined" rel="stylesheet" />
    <link rel="stylesheet" href="css/core.css?v=<?= file_exists(__DIR__ . '/../css/core.css') ? filemtime(__DIR__ . '/../css/core.css') : '1' ?>">
    <link rel="stylesheet" href="css/components.css?v=<?= file_exists(__DIR__ . '/../css/components.css') ? filemtime(__DIR__ . '/../css/components.css') : '1' ?>">
    <link rel="stylesheet" href="css/pages/programme.css?v=<?= file_exists(__DIR__ . '/../css/pages/programme.css') ? filemtime(__DIR__ . '/../css/pages/programme.css') : '1' ?>">
    <script>
        window.HasEditProgramme = <?php echo hasPermission($pdo, 'edit_programme') ? 'true' : 'false'; ?>;
        window.HasManageSettings = <?php echo hasPermission($pdo, 'manage_settings') ? 'true' : 'false'; ?>;
        window.HasManageUsers = <?php echo hasPermission($pdo, 'manage_users') ? 'true' : 'false'; ?>;
    </script>
</head>
<body>
    <div class="programme-container">
        <div class="month-header">
            <div class="logos logo-left">
                <img src="images/rafac-logo-dark.svg" alt="RAFAC Logo" class="header-logo">
            </div>
            <div class="month-header-content">
                <h1 id="month-title">Training Programme</h1>
            </div>
        </div>
        
        <div class="position-relative">
            <table class="prog-table" id="prog-table">
                <thead>
                    <tr>
                        <th rowspan="2" class="date-col">Date</th>
                        <th rowspan="2" class="uniform-col">Uniform</th>
                        <th id="classifications-header" class="border-bottom-black">Classifications</th>
                        <th rowspan="2" class="duty-col">Duties</th>
                        <th rowspan="2" class="notes-col">Notes</th>
                    </tr>
                    <tr id="classifications-subheader">
                        <!-- Populated by JS -->
                    </tr>
                </thead>
                <tbody id="prog-body">
                    <!-- Rows populated by JS -->
                </tbody>
            </table>
        </div>

        <div class="no-print month-nav flex-center mt-md">
            <div class="btn-group">
                <button class="btn btn-sm" id="btn-prev-month"><span class="material-symbols-outlined icon-sm">chevron_left</span> <span id="lbl-prev-month">Previous Month</span></button>
                <button class="btn btn-sm" id="btn-next-month"><span id="lbl-next-month">Next Month</span> <span class="material-symbols-outlined icon-sm">chevron_right</span></button>
            </div>
        </div>
        
        <div class="mt-lg">
            <h3 class="mb-sm">Month Notes</h3>
            <div id="month-notes-container" class="editable-cell month-notes-container" data-type="month-notes"></div>
        </div>
        
    </div>
    
    
    <!-- Popovers -->
    <div id="activity-popover" class="popover-panel" popover>
        <div class="flex-row justify-between align-center mb-sm">
            <h3 style="margin: 0;">Edit Activity</h3>
            <button id="btn-act-clear" class="btn-icon text-error" title="Clear Activity" style="background: none; border: none; cursor: pointer; padding: 4px; display: flex;"><span class="material-symbols-outlined">delete</span></button>
        </div>
        <input type="text" id="act-name" list="dl-activities" placeholder="Activity Name" class="form-control">
        <div class="popular-btns mb-sm" id="act-popular-btns"></div>
        <hr class="mb-sm">
        
        <div id="act-type" class="radio-selector-group mb-sm flex-row flex-wrap gap-xs"></div>
        <div id="act-admin-link-container" class="mb-sm hidden flex-row justify-end gap-sm"><a href="index.php?page=admin&tab=tab-programme&subtab=activities" class="manage-link">Manage Activity Types</a></div>
        <hr class="mb-sm">
        
        <select id="act-instructor" class="form-control"></select>
        <div class="popular-btns mb-md flex-wrap gap-xs" id="staff-popular-btns"></div>
        <div id="staff-admin-link-container" class="mb-sm hidden flex-row justify-end gap-sm"><a href="index.php?page=admin&tab=tab-programme&subtab=staff" class="manage-link">Manage Staff</a></div>
        
        <div class="popover-footer flex-row gap-xs w-100">
            <button id="btn-act-merge" class="btn btn-secondary btn-sm flex-1" title="Merge Left"><span class="material-symbols-outlined btn-icon-md mr-xs">keyboard_double_arrow_left</span> Merge</button>
            <button id="btn-act-split" class="btn btn-secondary btn-sm flex-1" title="Split"><span class="material-symbols-outlined btn-icon-md">view_column_2</span></button>
            <button id="btn-act-merge-right" class="btn btn-secondary btn-sm flex-1" title="Merge Right">Merge <span class="material-symbols-outlined btn-icon-md ml-xs">keyboard_double_arrow_right</span></button>
            <button id="btn-act-save" class="btn btn-primary btn-sm flex-2" title="Save"><span class="material-symbols-outlined btn-icon-md mr-xs">check</span> Save</button>
            <button id="btn-act-save-next" class="btn btn-primary btn-sm" title="Save & Next"><span class="material-symbols-outlined btn-icon-md">skip_next</span></button>
        </div>
    </div>
    
    <div id="uniform-popover" class="popover-panel" popover>
        <h3>Select Uniform</h3>
        <div id="unif-grid" class="unif-grid mb-sm"></div>
        <div id="unif-admin-link-container" class="mb-sm hidden flex-row justify-end gap-sm"><a href="index.php?page=admin&tab=tab-programme&subtab=uniforms" class="manage-link">Manage Uniforms</a></div>
        <div class="popover-footer popover-footer-start">
            <button id="btn-unif-clear" class="btn btn-secondary btn-sm" title="Clear"><span class="material-symbols-outlined btn-icon-md text-error">delete</span></button>
        </div>
    </div>

    <div id="duty-popover" class="popover-panel" popover>
        <h3>Edit Duties</h3>
        <label class="form-label text-sm font-bold mb-xs">Duty NCO</label>
        <select id="duty-nco-select" class="form-control mb-md"></select>
        <div id="nco-admin-link-container" class="mb-sm hidden flex-row justify-end gap-sm mt-xs"><a href="index.php?page=admin&tab=tab-programme&subtab=ncos" class="manage-link">Manage NCOs</a></div>

        <label class="form-label text-sm font-bold mb-xs">Duty Cadet</label>
        <input type="text" id="duty-cadet-input" placeholder="Duty Cadet" class="form-control mb-md">
        <div class="popover-footer flex-row gap-xs w-100">
            <button id="btn-duty-clear" class="btn btn-secondary btn-sm flex-1" title="Clear"><span class="material-symbols-outlined btn-icon-md text-error">delete</span></button>
            <button id="btn-duty-save" class="btn btn-primary btn-sm flex-1" title="Save"><span class="material-symbols-outlined btn-icon-md mr-xs">check</span> Save</button>
        </div>
    </div>

    <div id="notes-popover" class="popover-panel" popover>
        <h3>Edit Notes</h3>
        <div id="notes-list-editor" class="flex-col gap-xs mb-sm"></div>
        <datalist id="dl-notes"></datalist>
        <div class="flex-row gap-xs mb-sm">
            <input type="text" id="new-note-input" class="form-control flex-grow-1" placeholder="Type a note..." list="dl-notes" style="margin-bottom: 0;">
            <button id="btn-note-add" class="btn btn-primary btn-sm flex-center" title="Add Note"><span class="material-symbols-outlined btn-icon-md">add</span></button>
        </div>
        <div class="popular-btns flex-row flex-wrap gap-xs mb-sm" id="note-popular-btns"></div>
        <div class="popover-footer flex-row gap-xs w-100">
            <button id="btn-note-clear" class="btn btn-secondary btn-sm flex-1" title="Clear"><span class="material-symbols-outlined btn-icon-md text-error">delete</span></button>
            <button id="btn-note-save" class="btn btn-primary btn-sm flex-1" title="Save"><span class="material-symbols-outlined btn-icon-md mr-xs">check</span> Save</button>
        </div>
    </div>

    <!-- Interactive UI Layer -->
    <?php

 include 'components/menu.php'; ?>





    <script type="module" src="js/programme.js"></script>
</body>
</html>
