<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

/** Additional policy for already validated layouts. Never authorizes a release on its own. */
final class ImportRelease
{
    public static function enabled(): bool
    {
        return LayoutFile::receives() || (config('sunrice-visual-editor.layout.import_release') === true
            && FragmentImport::enabled(request()));
    }

    public static function pages(): bool
    {
        return LayoutFile::receives() || (config('sunrice-visual-editor.layout.page_release') === true && self::enabled());
    }

    /** @param list<array<string,mixed>> $tree */
    public static function permits(string $workspace, array $tree): bool
    {
        $import = str_starts_with($workspace, 'f5ed1700-');
        if ($import && (! self::enabled() || $tree === [])) {
            return false;
        }

        $targets = $links = [];

        return self::compatible($tree, $import, $import && self::pages(), $targets, $links)
            && ! array_diff_key($links, $targets);
    }

    /**
     * Whether a draft may be published. What is live already is asked `permits()` alone: a page someone published
     * by hand with frames of two editions stays as visitors know it.
     *
     * @param  list<array<string,mixed>>  $tree
     */
    public static function publishable(string $workspace, array $tree): bool
    {
        return Editions::single($tree) && self::permits($workspace, $tree);
    }

    /**
     * @param  list<array<string,mixed>>  $nodes
     * @param  array<string,true>  $targets
     * @param  array<string,true>  $links
     */
    private static function compatible(array $nodes, bool $import, bool $pages, array &$targets, array &$links, bool $hidden = false): bool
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
            $invisible = $hidden || ($node['hidden'] ?? false);
            if (! $invisible && isset($node['anchor'])) {
                if (! $pages || ! is_string($node['anchor']) || isset($targets[$node['anchor']])) {
                    return false;
                }
                $targets[$node['anchor']] = true;
            }
            if (! $invisible && str_starts_with($node['href'] ?? '', '#')) {
                $links[substr($node['href'], 1)] = true;
            }
            if (! self::compatible($node['children'], $import, $pages, $targets, $links, $invisible)) {
                return false;
            }
        }

        return true;
    }
}
