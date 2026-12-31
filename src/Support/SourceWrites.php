<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Support;

final class SourceWrites
{
    public const MESSAGE = 'Site source is read-only. Make source changes in an isolated development environment and deploy through Git.';

    public static function allowed(): bool
    {
        return Access::enabled()
            && config('sunrice-visual-editor.read_only') === false
            && in_array(app()->environment(), ['local', 'testing', 'staging'], true)
            && config('sunrice-visual-editor.source_writes') === true;
    }

    public static function authorize(): void
    {
        abort_unless(self::allowed(), 403, (string) __(self::MESSAGE));
    }
}
