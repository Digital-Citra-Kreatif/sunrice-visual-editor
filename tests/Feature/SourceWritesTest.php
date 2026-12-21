<?php

declare(strict_types=1);

use Sunrice\VisualEditor\Actions\Build;
use Sunrice\VisualEditor\Actions\CopyPackageView;
use Sunrice\VisualEditor\Actions\SaveCustomScript;
use Sunrice\VisualEditor\Actions\SaveStylesheet;
use Sunrice\VisualEditor\Actions\SaveTemplate;
use Symfony\Component\HttpKernel\Exception\HttpException;

it('denies every legacy mutation at the API and action boundary', function (string $environment, bool $emergency) {
    actingAsSuperAdmin();
    $this->app->instance('env', $environment);
    config([
        'sunrice-visual-editor.read_only' => $emergency,
        'sunrice-visual-editor.source_writes' => true,
        'sunrice-cms.ai.templates' => true,
    ]);

    $this->withSession(['_token' => 'fixture-token'])->withHeader('X-CSRF-TOKEN', 'fixture-token');

    $api = '/admin/visual-editor/api/';
    foreach ([
        ['POST', 'build'],
        ['POST', 'styles/link'],
        ['POST', 'styles/files/custom.css/changes'],
        ['PUT', 'styles/files/custom.css/source'],
        ['PUT', 'scripts/custom'],
        ['POST', 'templates/example.blade.php/operations'],
        ['PUT', 'templates/example.blade.php/source'],
        ['POST', 'templates/entry.blade.php/copy'],
    ] as [$method, $path]) {
        $this->json($method, $api.$path)->assertForbidden()->assertJsonPath('reason', 'source_read_only');
    }

    foreach ([
        [Build::class, []],
        [CopyPackageView::class, ['entry.blade.php']],
        [SaveCustomScript::class, ['', '']],
        [SaveStylesheet::class, ['custom.css', '', '']],
        [SaveTemplate::class, ['example.blade.php', '', '']],
    ] as [$action, $args]) {
        expect(fn () => app($action)->handle(...$args))->toThrow(HttpException::class, 'Site source is read-only');
    }

    $this->getJson($api.'templates')->assertOk();
})->with([['production', false], ['unknown-host', false], ['local', true]]);
