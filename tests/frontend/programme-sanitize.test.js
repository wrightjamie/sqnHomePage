import fs from 'fs';
import path from 'path';
import { escapeHtml, sanitizeCssColor } from '../../js/utils/sanitize.js';

describe('sanitizeCssColor & Programme XSS Hardening', () => {
    it('allows safe hex, rgb/rgba, and CSS variable tokens', () => {
        expect(sanitizeCssColor('#fff')).toBe('#fff');
        expect(sanitizeCssColor('#002F5F')).toBe('#002F5F');
        expect(sanitizeCssColor('#002f5fcc')).toBe('#002f5fcc');
        expect(sanitizeCssColor('rgb(10, 20, 30)')).toBe('rgb(10, 20, 30)');
        expect(sanitizeCssColor('rgba(10, 20, 30, 0.5)')).toBe('rgba(10, 20, 30, 0.5)');
        expect(sanitizeCssColor('var(--raf-logo-2)')).toBe('var(--raf-logo-2)');
    });

    it('rejects CSS injection strings and malformed color values', () => {
        expect(sanitizeCssColor('red; background-image: url(javascript:alert(1))')).toBe('');
        expect(sanitizeCssColor('expression(alert(1))')).toBe('');
        expect(sanitizeCssColor('#fff" onmouseover="alert(1)')).toBe('');
        expect(sanitizeCssColor('url(https://evil.test)')).toBe('');
        expect(sanitizeCssColor(null)).toBe('');
    });

    it('ensures js/programme.js imports and uses escapeHtml and sanitizeCssColor on dynamic fields', () => {
        const src = fs.readFileSync(path.resolve(__dirname, '../../js/programme.js'), 'utf8');
        expect(src).toContain('import { escapeHtml, sanitizeCssColor } from "./utils/sanitize.js"');
        expect(src).toContain('escapeHtml(unifText)');
        expect(src).toContain('escapeHtml(rowData.duty_nco');
        expect(src).toContain('escapeHtml(rowData.duty_cadet');
        expect(src).toContain('escapeHtml(act.name');
        expect(src).toContain('escapeHtml(act.instructor)');
        expect(src).toContain('sanitizeCssColor(unifObj.color)');
        expect(src).toContain('sanitizeCssColor(actTypeObj.color)');
        expect(escapeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
    });
});
