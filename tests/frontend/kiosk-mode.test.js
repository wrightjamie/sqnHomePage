const fs = require('fs');
const path = require('path');

describe('Display Board Kiosk (Slideshow-Only) Mode', () => {
    const root = path.resolve(__dirname, '../..');
    const phpTemplate = fs.readFileSync(path.join(root, 'pages/displayboard.php'), 'utf8');
    const css = fs.readFileSync(path.join(root, 'css/pages/index.css'), 'utf8');
    const js = fs.readFileSync(path.join(root, 'js/display-board.js'), 'utf8');

    it('adds kiosk-mode body class and gates interactive UI in displayboard.php while keeping swoosh sidebar', () => {
        expect(phpTemplate).toContain('$isKiosk = isKioskModeRequest();');
        expect(phpTemplate).toContain('class="kiosk-mode"');
        expect(phpTemplate).toContain('<header id="swoosh-sidebar">');
        expect(phpTemplate).toContain('<?php if (!$isKiosk): ?>');
        expect(phpTemplate).toContain("include 'components/menu.php'");
    });

    it('hides interactive controls via CSS under body.kiosk-mode', () => {
        expect(css).toContain('body.kiosk-mode #top-right-controls');
        expect(css).toContain('body.kiosk-mode #bottom-right-controls');
        expect(css).toContain('body.kiosk-mode #slideshow-menu');
        expect(css).toContain('body.kiosk-mode .prog-nav-btn');
    });

    it('guards optional DOM elements and suppresses edit/nav controls in display-board.js', () => {
        expect(js).toContain('isKioskMode');
        expect(js).toContain("document.getElementById('gallery-pagination')");
        expect(js).toContain('if (isKioskMode || !menu) return;');
        expect(js).toContain('if (isKioskMode) return;');
    });
});
