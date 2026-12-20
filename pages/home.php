<?php if (!defined('IN_ROUTER')) { die('Direct access not permitted'); } ?>
<?php


require_once 'api/config.php';
require_once 'api/utils.php';
require_once 'api/version_helpers.php';

requirePagePermission($pdo, 'view_home');
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="csrf-token" content="<?= htmlspecialchars(getCsrfToken()) ?>">
  <title>RAFAC Squadron Homepage</title>
  <?php $kioskGuardMode = 'redirect'; include 'components/kiosk_guard.php'; ?>
  
  <!-- Favicon -->
  <link rel="icon" href="uploads/roundel.svg" type="image/svg+xml">

  <!-- Core & Components -->
  <link rel="stylesheet" href="css/core.css">
  <link rel="stylesheet" href="css/components.css">
  <!-- Page Styles -->
  <link rel="stylesheet" href="css/pages/home.css">
  <!-- Editor Styles -->
  <link rel="stylesheet" href="css/pages/home-editor.css">
  
  <!-- Phosphor Icons Script -->
  <script src="https://unpkg.com/@phosphor-icons/web"></script>

  <!-- Material Symbols for controls -->
  <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined" rel="stylesheet" />
</head>
<body>
  
  <div class="container">
    <div id="app-root"></div>
  </div>

  <div class="app-version" aria-label="Application version">v<?= htmlspecialchars(getAppVersion(), ENT_QUOTES, 'UTF-8') ?></div>

  <!-- Interactive UI Layer -->
  <?php

 include 'components/menu.php'; ?>

  <!-- Gallery Modal for background picking -->
    <?php

 include 'components/gallery.php'; ?>
    <?php include 'components/image_editor.php'; ?>





  <script type="module" src="js/utils/image-editor.js?v=<?= file_exists(__DIR__ . '/../js/utils/image-editor.js') ? filemtime(__DIR__ . '/../js/utils/image-editor.js') : '1' ?>"></script>
  <script type="module" src="js/home.js"></script>
</body>
</html>
