<?php
// components/kiosk_guard.php
// Synchronous client-side localStorage kiosk guard so locked-URL devices
// launch directly into slideshow-only Display Board mode without flash.
$kioskGuardMode = $kioskGuardMode ?? 'redirect';
?>
<script>
(function () {
    var falsy = { '': true, '0': true, 'false': true, 'off': true, 'no': true };
    var enabled = false;
    try {
        var params = new URLSearchParams(window.location.search);
        if (params.has('kiosk')) {
            var urlVal = String(params.get('kiosk') || '').trim().toLowerCase();
            enabled = (urlVal === '') || !falsy[urlVal];
        } else {
            var stored = window.localStorage.getItem('kiosk');
            if (stored !== null && stored !== undefined) {
                var storedVal = String(stored).trim().toLowerCase();
                enabled = !falsy[storedVal];
            }
        }
    } catch (_) {
        enabled = false;
    }
    if (!enabled) return;
<?php if ($kioskGuardMode === 'apply'): ?>
    if (document.body) {
        document.body.classList.add('kiosk-mode');
    }
<?php else: ?>
    window.location.replace('index.php?page=displayboard');
<?php endif; ?>
})();
</script>
