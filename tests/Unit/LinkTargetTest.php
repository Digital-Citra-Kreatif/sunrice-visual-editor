<?php

declare(strict_types=1);

use Sunrice\VisualEditor\Layout\LinkTarget;

it('accepts page, web, email and phone links written plainly', function (string $href) {
    expect(LinkTarget::valid($href))->toBeTrue();
})->with([
    '/', '/visit', '/tentang/kami_2/',
    'https://example.com', 'https://www.example.co.id/karier?ref=home&x=1#top', 'https://example.com:8443/a%20b',
    'https://wa.me/628001000420?text=Halo%20Sigana', 'https://api.whatsapp.com/send?phone=628001000420',
    'mailto:halo@sigana.example', 'mailto:halo@sigana.example?subject=Minta%20penawaran&body=Halo%0AKami',
    'tel:+628001000420', 'tel:08001000891',
]);

it('refuses every other scheme and any disguised form', function (mixed $href) {
    expect(LinkTarget::valid($href))->toBeFalse();
})->with([
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', "java\nscript:alert(1)", ' javascript:alert(1)', "\x01javascript:alert(1)", 'javascript&colon;alert(1)',
    'data:text/html,<script>1</script>', 'vbscript:x', 'blob:https://example.com/1', 'file:///etc/passwd', 'ftp://example.com', 'whatsapp://send?phone=62', 'intent://x#Intent;end',
    'http://example.com', '//example.com', '/\\example.com', '\\\\example.com', '/%2fexample.com', '/a//b', '/a/../b', 'visit', 'https:example.com', 'https:/example.com', 'https:///example.com',
    'https://user@example.com', 'https://user:pass@example.com', 'https://example.com@evil.test', 'https://example.com\\@evil.test', 'https://127.0.0.1/', 'https://[::1]/', 'https://localhost/', 'https://2130706433/', 'https://exämple.com/', 'https://example.com:99999999/',
    "https://example.com/\n", 'https://example.com/a b', 'https://example.com/"onclick="x', "https://example.com/'x", 'https://example.com/<x>', 'https://example.com/%zz', 'https://example.com/{{ x }}', 'https://example.com/`x`',
    'mailto:', 'mailto:halo', 'mailto:a@b.example,c@d.example', 'mailto:a@b.example?cc=x@y.example', 'mailto:a@b.example?subject=Hi%0D%0ABcc:x@y.example', 'mailto:a@b.example?subject=Hi%0abcc', 'mailto:a@b.example?subject=a b',
    'tel:', 'tel:12', 'tel:+62 800', 'tel:0800;ext=1', 'tel:*#06#', 'tel:javascript', 'tel:123456789012345678901',
    '#', '#top', '', null, 5, [['x']], str_repeat('/a', 121), 'https://example.com/'.str_repeat('a', 500),
]);

it('opens other sites in a new tab without handing them this page', function () {
    expect(LinkTarget::attributes('https://example.com/a?b=1&c=2'))->toBe(' href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer"')
        ->and(LinkTarget::attributes('/visit'))->toBe(' href="/visit"')
        ->and(LinkTarget::attributes('#sv-target-2'))->toBe(' href="#sv-target-2"')
        ->and(LinkTarget::attributes('mailto:a@b.example?subject=x&body=y'))->toBe(' href="mailto:a@b.example?subject=x&amp;body=y"')
        ->and(LinkTarget::attributes(''))->toBe('');
});

it('accepts what the editor makes of typed links, and none of what it refuses', function () {
    $links = json_decode((string) file_get_contents(__DIR__.'/../fixtures/links.json'), true, flags: JSON_THROW_ON_ERROR);
    foreach ($links['accepted'] as [$typed, $stored]) {
        if ($stored !== null && $stored !== '') {
            expect(LinkTarget::valid($stored) || LinkTarget::anchor($stored))->toBeTrue($stored);
        }
    }
    foreach ($links['refused'] as $typed) {
        expect(LinkTarget::valid($typed) || LinkTarget::anchor($typed))->toBeFalse($typed);
    }
});
