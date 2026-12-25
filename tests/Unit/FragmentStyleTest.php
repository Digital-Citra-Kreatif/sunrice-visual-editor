<?php

declare(strict_types=1);

use Sunrice\VisualEditor\Layout\FragmentStyle;

it('requires canonical bounded style constructors in every edit group', function () {
    $paint = [
        'background-image' => ['gradient', 135, 'fff', '224466cc'],
        'padding-top' => ['vw', 2.5],
        'width' => ['vw', 100],
        'gap' => ['%', 10],
        'line-height' => ['px', 28],
        'letter-spacing' => ['px', -0.5],
        'text-wrap' => ['choice', 'balance'],
        'align-self' => ['choice', 'center'],
    ];
    expect(FragmentStyle::validEdits(['desktop' => $paint, 'all' => $paint]))->toBeTrue();
    foreach ([null, [], ['wide' => $paint], ['phone' => []], ['phone' => 'red'], ['all' => array_fill(0, 33, $paint)]] as $bad) {
        expect(FragmentStyle::validEdits($bad))->toBeFalse();
    }
    foreach ([
        ['background-image' => ['gradient', 361, 'abc', 'fff']],
        ['background-image' => ['gradient', 90, 'abc', 'fff);url(x)']],
        ['background-image' => ['choice', 'url(x)']],
        ['color' => ['choice', 'var(--ink)']],
        ['padding' => ['vw', 17]], ['width' => ['vw', 101]], ['width' => ['vw', INF]],
        ['letter-spacing' => ['px', -5]], ['line-height' => ['px', 241]],
        ['position' => ['choice', 'fixed']], ['height' => ['choice', 'calc(1px)']],
    ] as $bad) {
        expect(FragmentStyle::validEdits(['phone' => $bad]))->toBeFalse();
    }
});

it('preserves asymmetric tracks and directional gradients with alpha through typed round trips', function () {
    $grid = FragmentStyle::parse('grid-template-columns', 'minmax(0, 1.25fr) 2fr 0.75fr');
    $gradient = FragmentStyle::parse('background-image', 'linear-gradient(to right, rgba(10, 20, 30, .5), #ffff)');
    expect($grid)->toBe(['tracks', 125, 200, 75])
        ->and($gradient)->toBe(['gradient', 90, '0a141e80', 'ffffffff'])
        ->and(FragmentStyle::valid(['grid-template-columns' => $grid, 'background-image' => $gradient]))->toBeTrue();
    foreach ([['tracks', 10], ['tracks', 10, 1201], ['tracks', 1, 20], ['tracks', '20', 10], ['tracks', 10, 10], ['tracks', 100, 200, 300, 400, 500]] as $bad) {
        expect(FragmentStyle::valid(['grid-template-columns' => $bad]))->toBeFalse();
    }
});

it('takes the space a browser puts around a line, and no other font-relative margin', function () {
    foreach (['margin-top', 'margin-bottom'] as $name) {
        expect(FragmentStyle::parse($name, '1em'))->toBe(['em', 1])
            ->and(FragmentStyle::validCascade([[0, null, [$name => ['em', 1]]]]))->toBeTrue();
        foreach ([['em', 2], ['em', -1], ['em', 1.0], ['em', '1'], ['em', 1, 1]] as $bad) {
            expect(FragmentStyle::valid([$name => $bad]))->toBeFalse();
        }
    }
    expect(FragmentStyle::valid(['margin-left' => ['em', 1]]))->toBeFalse()
        ->and(FragmentStyle::valid(['padding-top' => ['em', 1]]))->toBeFalse();
});

it('takes a measured place in its own container, and nothing that leaves it', function () {
    $good = [
        ['grid-column', '2 / 13', ['lines', 2, 13], '2 / 13'],
        ['grid-row', '1 25', ['lines', 1, 25], '1 / 25'],
        ['grid-row', 'auto', ['choice', 'auto'], 'auto'],
        ['z-index', '9', ['number', 9], '9'],
        ['opacity', '.35', ['number', 0.35], '0.35'],
        ['opacity', '1', ['number', 1], '1'],
        ['line-height', '2', ['number', 2], '2'],
        ['line-height', '1.45', ['number', 1.45], '1.45'],
        ['grid-template-rows', '40px minmax(120px,auto) minmax(0px,900fr)', ['rows', '40px', 120, '0-900fr'], '40px minmax(120px,auto) minmax(0px,900fr)'],
        ['grid-template-columns', '24fr 300fr 24fr 11fr 90fr', ['spans', '24fr', '300fr', '24fr', '11fr', '90fr'], 'minmax(0,24fr) minmax(0,300fr) minmax(0,24fr) minmax(0,11fr) minmax(0,90fr)'],
        // As before edition 3, to the byte.
        ['grid-template-columns', '1fr', ['columns', 1], 'repeat(1,minmax(0,1fr))'],
        ['grid-template-columns', '1fr 1fr 1fr 1fr 1fr', ['columns', 5], 'repeat(5,minmax(0,1fr))'],
        ['background-image', 'linear-gradient(90deg,#000000 0%,#11223380 40%,#ffffff 100%)', ['blend', 90, '000000-0', '11223380-40', 'ffffff-100'], 'linear-gradient(90deg,#000000 0%,#11223380 40%,#ffffff 100%)'],
        ['display', 'none', ['choice', 'none'], 'none'],
    ];
    foreach ($good as [$name, $css, $tokens, $printed]) {
        expect(FragmentStyle::parse($name, $css))->toBe($tokens)
            ->and(FragmentStyle::format($tokens))->toBe($printed)
            ->and(FragmentStyle::valid([$name => $tokens]))->toBeTrue();
    }
    foreach ([
        ['grid-column', '2 / 14'], ['grid-column', '3 / 2'], ['grid-column', '0 / 2'], ['grid-column', '-1 / 2'], ['grid-column', 'span 2'], ['grid-row', '1 / 26'],
        ['z-index', '10'], ['z-index', '-1'], ['z-index', '99999'], ['opacity', '0'], ['opacity', '0.04'], ['opacity', '2'],
        ['grid-template-rows', '20001px'], ['grid-template-rows', 'minmax(0px,20001fr)'], ['grid-template-rows', implode(' ', array_fill(0, 25, '10px'))], ['grid-template-rows', 'repeat(3,1fr)'],
        ['grid-template-columns', implode(' ', array_fill(0, 13, '10fr'))], ['background-image', 'linear-gradient(90deg,#000000 0%,#111111 40%,#ffffff 101%)'],
        ['background-image', 'linear-gradient(90deg,#000000 0%,#111111 40%,url(x) 100%)'], ['position', 'fixed'], ['position', 'absolute'], ['top', '0px'], ['transform', 'none'],
    ] as [$name, $css]) {
        $tokens = FragmentStyle::parse($name, $css);
        expect($tokens === null || ! FragmentStyle::valid([$name => $tokens]))->toBeTrue($name.': '.$css);
    }
    foreach ([['grid-column', ['lines', 1, 14]], ['grid-column', ['lines', '1', 2]], ['z-index', ['number', 10]], ['z-index', ['number', '1']], ['opacity', ['number', 0]], ['grid-template-rows', ['rows', 'x']], ['grid-template-rows', ['rows', 20001]], ['background-image', ['blend', 90, '000000-0', 'red-40']]] as [$name, $tokens]) {
        expect(FragmentStyle::valid([$name => $tokens]))->toBeFalse($name.json_encode($tokens));
    }
});
