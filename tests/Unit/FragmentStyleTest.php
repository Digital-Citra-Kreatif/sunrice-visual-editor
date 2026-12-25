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
