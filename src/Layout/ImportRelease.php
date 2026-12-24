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

    public static function pages(): bool
    {
        return config('sunrice-visual-editor.layout.page_release') === true && self::enabled();
    }

    /** @param list<array<string,mixed>> $tree */
    public static function permits(string $workspace, array $tree): bool
    {
        $import = str_starts_with($workspace, 'f5ed1700-');
        if ($import && (! self::enabled() || $tree === [])) {
            return false;
        }

        return self::compatible($tree, $import, $import && self::pages());
    }

    /** @param list<array<string,mixed>> $nodes */
    private static function compatible(array $nodes, bool $import, bool $pages): bool
    {
        foreach ($nodes as $node) {
            if (isset($node['version']) && ! ($pages && $node['type'] === 'cta' && $node['version'] === 2)) {
                return false;
            }
            $marked = str_starts_with($node['id'], 'f5ed1700-');
            if ($import) {
                $picture = $pages && $node['type'] === 'image' && ($node['element'] ?? null) === 'img' && isset($node['field'], $node['media']);
                $link = $pages && $node['type'] === 'cta' && ($node['element'] ?? null) === 'a' && isset($node['href'], $node['label']);
                if (! $marked || ! isset($node['element']) || isset($node['bindings'])
                    || (! $picture && (isset($node['field']) || isset($node['media']) || (! $link && $node['type'] !== 'fragment')))) {
                    return false;
                }
            } elseif ($marked || isset($node['element'])) {
                return false;
            }
            if (! self::compatible($node['children'], $import, $pages)) {
                return false;
            }
        }

        return true;
    }
}
