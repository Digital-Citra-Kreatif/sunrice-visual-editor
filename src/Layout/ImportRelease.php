<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

/** Additional policy for already validated layouts. Never authorizes a release on its own. */
final class ImportRelease
{
    public static function enabled(): bool
    {
        return config('sunrice-visual-editor.layout.import_release') === true
            && FragmentImport::enabled(request());
    }

    /** @param list<array<string,mixed>> $tree */
    public static function permits(string $workspace, array $tree): bool
    {
        $import = str_starts_with($workspace, 'f5ed1700-');
        if ($import && (! self::enabled() || $tree === [])) {
            return false;
        }

        return self::compatible($tree, $import);
    }

    /** @param list<array<string,mixed>> $nodes */
    private static function compatible(array $nodes, bool $import): bool
    {
        foreach ($nodes as $node) {
            if (isset($node['version'])) {
                return false;
            }
            $marked = str_starts_with($node['id'], 'f5ed1700-');
            if ($import) {
                if (! $marked || $node['type'] !== 'fragment' || ! isset($node['element'])
                    || isset($node['bindings']) || isset($node['field']) || isset($node['media'])) {
                    return false;
                }
            } elseif ($marked || isset($node['element'])) {
                return false;
            }
            if (! self::compatible($node['children'], $import)) {
                return false;
            }
        }

        return true;
    }
}
