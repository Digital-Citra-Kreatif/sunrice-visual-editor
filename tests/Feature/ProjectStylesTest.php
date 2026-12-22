<?php

declare(strict_types=1);

use Sunrice\VisualEditor\Layout\ProjectStyles;

it('exposes only complete versioned typed styles in the local import workspace', function () {
    $style = ['version' => 2, 'values' => ['color' => '#146744', 'font-weight' => '700']];
    config([
        'sunrice-visual-editor.layout.inline' => true,
        'sunrice-visual-editor.layout.library' => true,
        'sunrice-visual-editor.layout.import' => true,
        'sunrice-visual-editor.layout.project_styles' => [
            'Title' => $style,
            'Missing version' => ['values' => ['color' => '#fff']],
            'Unsafe' => ['version' => 1, 'values' => ['color' => '#fff', 'background-image' => 'url(secret)']],
            'Unsupported' => ['version' => 1, 'values' => ['position' => 'fixed']],
        ],
    ]);
    expect(ProjectStyles::catalog())->toBe([]);
    app()->instance('env', 'local');
    expect(ProjectStyles::catalog())->toBe([[
        'label' => 'Title', 'version' => 2, 'paint' => ['color' => ['hex', '146744'], 'font-weight' => ['number', 700]],
    ]]);
    config(['sunrice-visual-editor.layout.project_styles' => array_fill(0, 25, $style)]);
    expect(ProjectStyles::catalog())->toBe([]);
});
