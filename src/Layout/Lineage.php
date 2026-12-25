<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

/**
 * Whether a layout that is said to be started from the live page really goes
 * on with it, or is an older one still. The browser says where a draft was
 * started; this looks at the sections, by their ids and what is in them.
 */
final class Lineage
{
    /**
     * @param  list<array<string, mixed>>  $tree  what is saved now
     * @param  list<array<string, mixed>>  $old  earlier work, started from another version
     * @param  list<array<string, mixed>>  $live
     * @param  bool  $says  whether it is this save that says so for the first time
     */
    public static function old(array $tree, array $old, array $live, bool $says): bool
    {
        [$now, $before, $new] = [self::parts($tree), self::parts($old), self::parts($live)];
        if ($now === $new) {
            return false;
        }
        if (array_intersect_key($now['nodes'], $new['nodes']) === []) {
            // Nothing of the live page is in it. It may have been emptied and filled again, but not with the old sections.
            return $says || array_intersect($now['nodes'], array_diff($before['nodes'], $new['nodes'])) !== [];
        }
        // Of what the live page changed: how much is in it as it was before, and how much as it is live.
        $was = $is = 0;
        foreach (['nodes', 'orders'] as $part) {
            foreach ($before[$part] + $new[$part] as $id => $any) {
                $values = [$before[$part][$id] ?? null, $new[$part][$id] ?? null];
                if (! isset($now[$part][$id]) || $values[0] === $values[1]) {
                    continue;
                }
                // A section that only one of them has is recognised whatever was changed in it since.
                $was += (int) ($values[1] === null || $now[$part][$id] === $values[0]);
                $is += (int) ($values[0] === null || $now[$part][$id] === $values[1]);
            }
        }
        if ($was !== $is || $was > 0) {
            return $was > $is;
        }

        // Neither: it says so for the first time and has nothing to show for it, or what was added to the live page is not in it.
        return $says || array_diff_key($new['nodes'], $before['nodes']) !== [];
    }

    /**
     * Whether two layouts have a section in common.
     *
     * @param  list<array<string, mixed>>  $one
     * @param  list<array<string, mixed>>  $other
     */
    public static function related(array $one, array $other): bool
    {
        return array_intersect_key(self::parts($one)['nodes'], self::parts($other)['nodes']) !== [];
    }

    /**
     * What is in each section, and which sections are in it in what order: by its id, and '' for the page.
     *
     * @param  list<array<string, mixed>>  $tree
     * @return array{nodes: array<string, string>, orders: array<string, string>}
     */
    private static function parts(array $tree): array
    {
        $parts = ['nodes' => [], 'orders' => []];
        $walk = static function (array $children, string $id) use (&$walk, &$parts): void {
            $parts['orders'][$id] = implode(' ', array_column($children, 'id'));
            foreach ($children as $node) {
                $walk($node['children'], $node['id']);
                $parts['nodes'][$node['id']] = json_encode(self::sorted(array_diff_key($node, ['id' => true, 'children' => true])), JSON_THROW_ON_ERROR);
            }
        };
        $walk($tree, '');

        return $parts;
    }

    private static function sorted(mixed $value): mixed
    {
        if (! is_array($value)) {
            return $value;
        }
        if (! array_is_list($value)) {
            ksort($value);
        }

        return array_map(self::sorted(...), $value);
    }
}
