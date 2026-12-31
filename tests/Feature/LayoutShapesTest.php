<?php

declare(strict_types=1);

use Illuminate\Validation\ValidationException;
use Sunrice\VisualEditor\Layout\Editions;
use Sunrice\VisualEditor\Layout\FragmentImport;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\SectionRegistry;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

uses(WithStarterSite::class);

beforeEach(function () {
    $this->setUpStarterSite();
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    $scope = new Scope('test-site', 'localhost', '/', 'cms.collections.show', 'en', 1, ['1'], ['2'], [], [], []);
    $this->tree = fn (string $html, array $files = []) => (new FragmentImport)->convert($files ? (string) json_encode(['html' => $html, 'files' => $files]) : $html, [])['tree'];
    $this->check = fn (array $tree) => (new SectionRegistry)->validate($tree, []);
    $this->draw = fn (string $html) => app(LayoutRenderer::class)->render($scope, ($this->check)(($this->tree)($html)), ['@locale' => 'en', '@library' => true]);
});

it('gives a header a menu of its own links that needs no script', function () {
    $html = '<div data-edition="3"><header><a href="/">Studio</a><nav><a href="/work">Work</a><a href="/work">Work</a><a href="#sv-target-1">Contact</a></nav><div data-menu="true"></div></header><section data-anchor="sv-target-1"><p>Write to us</p></section></div>';
    $page = ($this->draw)($html)['html'];
    preg_match('/popovertarget="(sv-menu-[a-f0-9-]+)"/', $page, $id);
    expect($page)->toContain('<nav popover autofocus tabindex="-1" id="'.$id[1].'" aria-label="Menu">', 'popovertargetaction="hide" aria-label="Close menu"',
        // It only ever shows the menu, so that one press is enough after a link to a place on the page.
        'popovertargetaction="show" aria-label="Menu"')
        ->not->toContain('<script', 'onclick');
    $menu = substr($page, (int) strpos($page, '<nav popover'), 900);
    $menu = substr($menu, 0, (int) strpos($menu, '</nav>'));
    expect(substr_count($menu, '>Work<'))->toBe(1)->and($menu)->toContain('>Contact<', 'href="#sv-target-1"');
    // A menu button outside a header has nothing to open, and isn't drawn.
    expect(($this->draw)('<div data-edition="3"><section><div data-menu="true"></div><p>Text</p></section></div>')['html'])->not->toContain('popover');
});

it('never changes the stylesheet of an edition that is out', function () {
    // Pages that were made with an edition are drawn with it for good. To draw something otherwise, add an edition: see docs/safe-layout-publishing.md.
    $finished = [
        2 => 'feeee73e83dd25a1ad15fcd5ba1f68b8ac7344b169688443e9630aed45bf0a06',
        3 => 'd2452d9387ac510e25108c6e4f2a8e7d119cd2c177838f4a2a4376d3a7c45303',
    ];
    expect(array_keys($finished))->toBe(Editions::KNOWN, 'Give the new edition its line here once it is finished.');
    foreach ($finished as $edition => $digest) {
        expect(hash('sha256', Editions::css($edition)))->toBe($digest, 'resources/css/edition-'.$edition.'.css was changed, and pages that are published with it would change. Put it back and add an edition instead.');
    }
});

it('shows a link without an address in the menu too, and not the name of the site', function () {
    $page = ($this->draw)('<div data-edition="3"><header><a>Studio</a><nav><a>About us</a><a href="/work">Work</a></nav><a>Book now</a><div data-menu="true"></div></header></div>')['html'];
    preg_match('/<nav popover.*?<\/nav>/s', $page, $menu);
    expect($menu[0])->toContain('<a>About us</a>', '<a href="/work">Work</a>', '<a>Book now</a>')->not->toContain('Studio');
    // A name that is no link: then the first link is a page.
    $page = ($this->draw)('<div data-edition="3"><header><p>Studio</p><a>Book now</a><nav><a href="/work">Work</a></nav><div data-menu="true"></div></header></div>')['html'];
    preg_match('/<nav popover.*?<\/nav>/s', $page, $menu);
    expect($menu[0])->toContain('<a>Book now</a>', '<a href="/work">Work</a>');
});

it('lists the pages of a header menu once, without the logo or a button that leads to one of them', function () {
    $menu = function (string $header): array {
        $page = ($this->draw)('<div data-edition="3"><header>'.$header.'<div data-menu="true"></div></header><section data-anchor="sv-target-1"><p>Write</p></section></div>')['html'];
        preg_match('/<nav popover.*?<\/nav>/s', $page, $nav);
        preg_match_all('/<a [^>]*href="([^"]*)"[^>]*>([^<]*)</', $nav[0] ?? '', $links);

        return array_combine($links[2], $links[1]);
    };
    expect($menu('<a href="/">Studio</a><nav><a href="/">Home</a><a href="/work">Work</a></nav><a href="/work">See our work</a><a href="/book">Book now</a>'))
        ->toBe(['Home' => '/', 'Work' => '/work', 'Book now' => '/book'])
        // Without a navigation, or where it names another place, each stays.
        ->and($menu('<a href="/">Studio</a><a href="/book">Book now</a>'))->toBe(['Studio' => '/', 'Book now' => '/book']);
});

it('gives the menu button the links of its whole header, wherever it stands', function () {
    $menu = function (string $page): string {
        preg_match('/<nav popover.*?<\/nav>/s', $page, $nav);

        return $nav[0] ?? '';
    };
    $page = ($this->draw)('<div data-edition="3"><header><a data-skip="true" href="#sv-target-1">Skip to content</a><nav><a href="/work">Work</a></nav><nav><div data-menu="true"></div></nav></header><main data-anchor="sv-target-1"><p>x</p></main></div>')['html'];
    expect($menu($page))->toContain('>Work<')->not->toContain('Skip to content');
    // A link that only a hidden part names as well stays.
    $tree = ($this->tree)('<div data-edition="3"><header><nav><a href="/book">Book a room</a></nav><a href="/book">Book</a><div data-menu="true"></div></header></div>');
    $tree[0]['children'][0]['children'][0]['hidden'] = true;
    $scope = new Scope('test-site', 'localhost', '/', 'cms.collections.show', 'en', 1, ['1'], ['2'], [], [], []);
    $page = app(LayoutRenderer::class)->render($scope, ($this->check)($tree), ['@locale' => 'en', '@library' => true])['html'];
    expect($menu($page))->toContain('>Book<')->not->toContain('Book a room');
});

it('takes parts that lie over each other only in a page of edition 3', function () {
    // Pasted into another page they are left out with a warning, as before.
    $made = (new FragmentImport)->convert('<section><p style="opacity:.5;z-index:3;grid-row:1 3;color:#112233">Text</p></section>', []);
    expect(json_encode($made['tree']))->not->toContain('z-index', 'opacity', 'grid-row')
        ->and(implode(' ', $made['warnings']))->toContain('z-index can’t be used here and was left out', 'opacity can’t be used here and was left out');
    foreach ([['z-index' => ['number', 9]], ['display' => ['choice', 'none']], ['grid-template-columns' => ['spans', '3fr', '20px']]] as $paint) {
        $tree = ($this->tree)('<div data-edition="2"><p>Text</p></div>');
        $tree[0]['children'][0]['paint'] = $paint;
        expect(fn () => ($this->check)($tree))->toThrow(ValidationException::class, 'This page has a part that can’t be saved');
        $tree[0]['edition'] = 3;
        expect(($this->check)($tree))->toHaveCount(1);
        $tree[0]['children'][0]['paint'] = [];
        $tree[0]['children'][0]['cascade'] = [[0, 767, $paint]];
        unset($tree[0]['edition']);
        expect(fn () => ($this->check)($tree))->toThrow(ValidationException::class, 'This page has a part that can’t be saved');
    }
});

it('refuses a frame that is a part, and values of another kind, without an error', function () {
    foreach (['<div data-edition="3" data-fold="open"><p>a</p><p>b</p></div>', '<div data-edition="3" data-shape="true"></div>'] as $html) {
        expect(fn () => ($this->check)(($this->tree)($html)))->toThrow(ValidationException::class);
    }
    foreach ([['color' => [[], 1]], ['grid-template-rows' => ['rows', 1.5]], ['grid-template-rows' => ['rows', true]], ['grid-template-columns' => ['spans', 1, 2]], ['background-image' => ['blend', 90, 1, 2]], ['opacity' => ['number', '1']]] as $paint) {
        $tree = ($this->tree)('<div data-edition="3"><p>Text</p></div>');
        $tree[0]['children'][0]['paint'] = $paint;
        expect(fn () => ($this->check)($tree))->toThrow(ValidationException::class);
    }
});

it('folds a text under its line, unless the line is a link', function () {
    $fold = fn (string $line, string $state = 'shut') => ($this->draw)('<div data-edition="3"><div data-fold="'.$state.'">'.$line.'<p>From nine to five.</p></div></div>')['html'];
    expect($fold('<h3>When are you open?</h3>'))->toMatch('/<details class="sv-element sv-fold sv-e-[a-f0-9-]+"><summary><h3/')->toContain('From nine to five.')
        ->and($fold('<h3>When?</h3>', 'open'))->toMatch('/<details [^>]* open><summary>/')
        ->and($fold('<a href="/hours">When?</a>'))->not->toContain('<details')->toContain('From nine to five.');
});

it('draws shapes and icons without anything to read or press in them', function () {
    $icon = htmlspecialchars((string) json_encode(['0 0 24.5 24', 24, 24, ['M0 0L2 4Z', 'currentColor', 'none', 0]]));
    $page = ($this->draw)('<div data-edition="3"><section><div data-shape="true" data-emblem="'.$icon.'"></div><a href="/help" data-emblem="'.$icon.'" data-quiet="true">Help</a><div data-shape="true"></div></section></div>')['html'];
    expect($page)->toMatch('/<div class="sv-element sv-shape sv-e-[a-f0-9-]+" aria-hidden="true"><svg/')
        ->toMatch('/<a[^>]* aria-label="Help">\s*<svg/')->not->toContain('</svg>Help');
});

it('refuses parts that are not what they say', function (string $html) {
    expect(fn () => ($this->check)(($this->tree)($html)))->toThrow(ValidationException::class);
})->with([
    'words in a shape' => '<div data-edition="3"><div data-shape="true"><p>Hidden</p></div></div>',
    'words in a menu button' => '<div data-edition="3"><header><div data-menu="true">Menu</div></header></div>',
    'a quiet link without an icon' => '<div data-edition="3"><a href="/x" data-quiet="true">Pay now</a></div>',
    'an unknown state' => '<div data-edition="3"><div data-fold="maybe"><p>a</p><p>b</p></div></div>',
    'a fold that is a section' => '<div data-edition="3"><section data-fold="shut"><p>a</p><p>b</p></section></div>',
    'an edition of the future' => '<div data-edition="4"><p>x</p></div>',
]);

it('refuses a saved tree that was changed by hand', function (string $key, mixed $value) {
    $tree = ($this->tree)('<div data-edition="3"><section><p>Open every day</p></section></div>');
    $tree[0]['children'][0]['children'][0][$key] = $value;
    expect(fn () => ($this->check)($tree))->toThrow(ValidationException::class);
})->with([['shape', true], ['menu', true], ['fold', 'shut'], ['quiet', true], ['emblem', '[]']]);

it('keeps a page to 64 drawings and 1024 selectors', function () {
    $icon = htmlspecialchars((string) json_encode(['0 0 24 24', 24, 24, ['M0 0L2 4Z', 'currentColor', 'none', 0]]));
    $icons = fn (int $n) => '<div data-edition="3">'.implode('', array_fill(0, 4, '<section>'.str_repeat('<div data-shape="true" data-emblem="'.$icon.'"></div>', intdiv($n, 4)).'</section>')).'</div>';
    expect(($this->check)(($this->tree)($icons(64))))->toHaveCount(1);
    expect(fn () => ($this->check)(($this->tree)($icons(68))))->toThrow(ValidationException::class);
    $sheet = fn (int $n) => [['name' => 'page.css', 'css' => implode('', array_map(fn (int $i) => ".a$i{color:#111111}", range(1, $n)))]];
    expect(($this->tree)('<link rel="stylesheet" href="page.css"><p class="a1">x</p>', $sheet(1024)))->toHaveCount(1);
    expect(fn () => ($this->tree)('<link rel="stylesheet" href="page.css"><p class="a1">x</p>', $sheet(1025)))->toThrow(ValidationException::class, 'The stylesheets have too many rules');
});

it('adds the rules of an edition only to the pages made with it', function () {
    $css = fn (string $edition) => ($this->draw)('<div'.$edition.'><section><p>Text</p></section></div>')['css'];
    expect($css(' data-edition="3"'))->toContain('sv-edition-3')->not->toContain('sv-edition-2')
        ->and($css(' data-edition="2"'))->toContain('sv-edition-2')->not->toContain('sv-edition-3', 'sv-fold', 'sv-menu-button')
        ->and($css(''))->not->toContain('sv-edition');
    // Out since the first release with editions: what it draws never changes.
    expect(sha1_file(__DIR__.'/../../resources/css/edition-2.css'))->toBe('0aea38f0d4f034b2d55d4b9a68bc5efcd02b32c1');
});

it('draws a wave as wide and as low as its place, and any other drawing in its own proportions', function () {
    $draw = fn (string $box) => ($this->draw)('<div data-edition="3"><section><div data-shape="true" data-emblem="'.e((string) json_encode([$box, 128, 13, ['M0 60V120H1200Z', '#003366', 'none', 0]])).'"></div><p>Text</p></section></div>')['html'];
    expect($draw('0 0 1200 120 none'))->toContain('viewBox="0 0 1200 120" preserveAspectRatio="none" width="128"')
        ->and($draw('0 0 1200 120'))->toContain('viewBox="0 0 1200 120" width="128"')->not->toContain('preserveAspectRatio');
});
