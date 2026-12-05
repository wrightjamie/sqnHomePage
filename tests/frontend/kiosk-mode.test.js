const fs = require('fs');
const path = require('path');

describe('Display Board Kiosk (Slideshow-Only) Mode', () => {
    const root = path.resolve(__dirname, '../..');
    const phpTemplate = fs.readFileSync(path.join(root, 'pages/displayboard.php'), 'utf8');
    const menuTemplate = fs.readFileSync(path.join(root, 'components/menu.php'), 'utf8');
    const css = fs.readFileSync(path.join(root, 'css/pages/index.css'), 'utf8');
    const js = fs.readFileSync(path.join(root, 'js/display-board.js'), 'utf8');

    it('adds kiosk-mode body class and gates slideshow tabs in displayboard.php while keeping swoosh sidebar and controls menu', () => {
        expect(phpTemplate).toContain('$isKiosk = isKioskModeRequest();');
        expect(phpTemplate).toContain('class="kiosk-mode"');
        expect(phpTemplate).toContain('<header id="swoosh-sidebar">');
        expect(phpTemplate).toContain('<?php if (!$isKiosk): ?>');
        expect(phpTemplate).toContain("include 'components/menu.php'");
    });

    it('gates navigation menu and user controls in menu.php while keeping slideshow playback controls', () => {
        expect(menuTemplate).toContain('$isKioskMode = !empty($isKiosk);');
        expect(menuTemplate).toContain('<?php if (!$isKioskMode): ?>');
        expect(menuTemplate).toContain('id="controls-wrapper"');
        expect(menuTemplate).toContain('id="btn-prev"');
        expect(menuTemplate).toContain('id="btn-pause-play"');
        expect(menuTemplate).toContain('id="btn-next"');
    });

    it('hides nav menu, user controls, and slide tabs via CSS while keeping playback and programme date controls visible', () => {
        expect(css).toContain('body.kiosk-mode #top-right-controls');
        expect(css).toContain('body.kiosk-mode #bottom-right-controls .hamburger-menu');
        expect(css).toContain('body.kiosk-mode #slideshow-menu');
        expect(css).not.toContain('body.kiosk-mode .prog-nav-btn');
        expect(css).not.toMatch(/body\.kiosk-mode\s+#bottom-right-controls\s*,/);
    });

    it('guards optional DOM elements and keeps programme date navigation enabled in display-board.js', () => {
        expect(js).toContain('isKioskMode');
        expect(js).toContain("document.getElementById('gallery-pagination')");
        expect(js).toContain('if (isKioskMode || !menu) return;');
        expect(js).toContain('if (isKioskMode) return;');
        expect(js).not.toContain('!isKioskMode && prevDate');
        expect(js).not.toContain('!isKioskMode && nextDate');
    });
});
