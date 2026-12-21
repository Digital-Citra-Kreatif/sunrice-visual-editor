<?php

declare(strict_types=1);

use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Sunrice\VisualEditor\Layout\SectionRegistry;

function registrySection(string $type = 'hero'): array
{
    return ['id' => (string) Str::uuid(), 'type' => $type, 'spacing' => 'normal', 'children' => []];
}

it('preserves the full supported tree and literal UTF-8 text', function () {
    $root = registrySection('card-group');
    $root['children'] = [registrySection('card') + ['title' => ' Selamat datang ', 'caption' => '<strong>Text</strong>']];
    $image = registrySection('image') + ['field' => 'cover', 'media' => '5'];

    $tree = app(SectionRegistry::class)->validate([$root, $image], ['cover' => 'image']);

    expect($tree[0]['children'][0]['title'])->toBe(' Selamat datang ')
        ->and($tree[0]['children'][0]['caption'])->toBe('<strong>Text</strong>')
        ->and($tree[1]['media'])->toBe(5);
});

it('rejects invalid keys, children, ids and media bindings', function () {
    $registry = app(SectionRegistry::class);
    $hero = registrySection();
    foreach ([
        [$hero + ['source' => '<strong>Unexpected property</strong>']],
        [array_replace($hero, ['children' => [registrySection('card')]])],
        [$hero, $hero],
        [registrySection('card')],
        [registrySection('image') + ['field' => 'cover', 'media' => true]],
        [registrySection('image') + ['field' => 'missing', 'media' => 5]],
        [array_replace($hero, ['spacing' => 'custom'])],
        [$hero + ['title' => str_repeat('é', 181)]],
    ] as $tree) {
        expect(fn () => $registry->validate($tree, ['cover' => 'image']))->toThrow(ValidationException::class);
    }
});

it('bounds total nodes including child slots', function () {
    $registry = app(SectionRegistry::class);
    $tree = array_map(fn () => registrySection(), range(1, 500));
    expect($registry->validate($tree, []))->toHaveCount(500);

    $tree[0] = array_replace(registrySection('card-group'), ['children' => [registrySection('card')]]);
    expect(fn () => $registry->validate($tree, []))->toThrow(ValidationException::class);
});

it('rejects forged presentation values and controls outside their slots', function () {
    config(['sunrice-visual-editor.layout.inline' => true]);
    foreach ([
        ['hidden' => 1], ['alt' => 'unexpected'], ['decorative' => true],
        ['styles' => ['phone' => ['spacing' => 'compact}</style>']]],
        ['styles' => ['base' => ['fit' => 'contain']]],
        ['styles' => ['tablet' => ['columns' => 'two']]],
        ['styles' => ['desktop' => ['align' => 'center']]],
    ] as $extra) {
        expect(fn () => app(SectionRegistry::class)->validate([registrySection() + $extra], []))->toThrow(ValidationException::class);
    }
});

it('checks the grid pin at the root and bounds independent leaf cards', function () {
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true]);
    $registry = app(SectionRegistry::class);
    $grid = registrySection('card-group') + ['version' => 2];
    $grid['children'] = array_map(fn () => registrySection('card'), range(1, 24));
    expect($registry->validate([$grid], [])[0]['children'])->toHaveCount(24);
    $grid['children'][] = registrySection('card');
    expect(fn () => $registry->validate([$grid], []))->toThrow(ValidationException::class);
    foreach ([registrySection('card') + ['version' => 1], registrySection('card-group') + ['version' => 2], ['id' => $grid['id']] + registrySection('card')] as $child) {
        $grid['children'] = [$child];
        expect(fn () => $registry->validate([$grid], []))->toThrow(ValidationException::class);
    }
});

it('ignores library opt-in outside local and testing', function () {
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true]);
    foreach (['staging', 'production'] as $environment) {
        app()->instance('env', $environment);
        expect(fn () => app(SectionRegistry::class)->validate([registrySection() + ['version' => 1]], []))->toThrow(ValidationException::class);
    }
});
