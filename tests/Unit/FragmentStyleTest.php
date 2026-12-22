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
