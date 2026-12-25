<?php

declare(strict_types=1);

use Illuminate\Validation\ValidationException;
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
    expect($page)->toContain('<nav popover autofocus tabindex="-1" id="'.$id[1].'" aria-label="Menu">', 'popovertargetaction="hide" aria-label="Close menu"')
        ->not->toContain('<script', 'onclick');
    $menu = substr($page, (int) strpos($page, '<nav popover'), 900);
    $menu = substr($menu, 0, (int) strpos($menu, '</nav>'));
    expect(substr_count($menu, '>Work<'))->toBe(1)->and($menu)->toContain('>Contact<', 'href="#sv-target-1"');
    // A menu button outside a header has nothing to open, and isn't drawn.
    expect(($this->draw)('<div data-edition="3"><section><div data-menu="true"></div><p>Text</p></section></div>')['html'])->not->toContain('popover');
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
    expect(fn () => ($this->tree)('<link rel="stylesheet" href="page.css"><p class="a1">x</p>', $sheet(1025)))->toThrow(ValidationException::class, '1024');
});

it('adds the rules of an edition only to the pages made with it', function () {
    $css = fn (string $edition) => ($this->draw)('<div'.$edition.'><section><p>Text</p></section></div>')['css'];
    expect($css(' data-edition="3"'))->toContain('sv-edition-3')->not->toContain('sv-edition-2')
        ->and($css(' data-edition="2"'))->toContain('sv-edition-2')->not->toContain('sv-edition-3', 'sv-fold', 'sv-menu-button')
        ->and($css(''))->not->toContain('sv-edition');
    // Out since the first release with editions: what it draws never changes.
    expect(sha1_file(__DIR__.'/../../resources/css/edition-2.css'))->toBe('0aea38f0d4f034b2d55d4b9a68bc5efcd02b32c1');
});
