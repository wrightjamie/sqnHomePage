import { escapeHtml, sanitizeUrl } from '../../js/utils/sanitize.js';

describe('sanitize.js', () => {
    describe('escapeHtml', () => {
        it('escapes HTML meta-characters and handles null/undefined', () => {
            expect(escapeHtml(null)).toBe('');
            expect(escapeHtml(undefined)).toBe('');
            expect(escapeHtml(`<img src="x" onerror='alert(1)'> & test`)).toBe(
                '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp; test'
            );
        });
    });

    describe('sanitizeUrl', () => {
        it('allows http, https, mailto, and safe relative URLs', () => {
            expect(sanitizeUrl('https://raf.mod.uk/aircadets')).toBe('https://raf.mod.uk/aircadets');
            expect(sanitizeUrl('http://feeds.bbci.co.uk/news/rss.xml')).toBe('http://feeds.bbci.co.uk/news/rss.xml');
            expect(sanitizeUrl('mailto:info@example.com')).toBe('mailto:info@example.com');
            expect(sanitizeUrl('uploads/photo.jpg')).toBe('uploads/photo.jpg');
            expect(sanitizeUrl('#')).toBe('#');
        });

        it('blocks javascript:, data:, vbscript:, protocol-relative, and control characters', () => {
            expect(sanitizeUrl('javascript:alert(1)')).toBe('');
            expect(sanitizeUrl('  JaVaScRiPt:alert(1)')).toBe('');
            expect(sanitizeUrl('data:text/html,<script>alert(1)</script>')).toBe('');
            expect(sanitizeUrl('vbscript:msgbox(1)')).toBe('');
            expect(sanitizeUrl('//evil.example.com/phish')).toBe('');
            expect(sanitizeUrl("https://ok.com\r\nfoo")).toBe('');
            expect(sanitizeUrl('uploads/test.png', { allowRelative: false })).toBe('');
        });
    });
});
