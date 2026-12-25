<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

/** What a layout has of the live page, by the ids of the sections and what is in them. */
final class Lineage
{
    /**
     * Whether two layouts are the same, section for section.
     *
     * @param  list<array<string, mixed>>  $one
     * @param  list<array<string, mixed>>  $other
     */
    public static function same(array $one, array $other): bool
    {
        return self::sorted($one) === self::sorted($other);
    }

    /**
     * Whether a layout is the earlier one still, wherever the live page is another.
     *
     * @param  list<array<string, mixed>>  $tree
     * @param  list<array<string, mixed>>  $old
     * @param  list<array<string, mixed>>  $live
     */
    public static function old(array $tree, array $old, array $live): bool
    {
        [$now, $before, $new] = [self::parts($tree), self::parts($old), self::parts($live)];
        if (self::bare($tree) === self::bare($old)) {
            return self::bare($old) !== self::bare($live);
        }
        $found = false;
        foreach ($before + $new as $id => $any) {
            $was = $before[$id] ?? null;
            if ($was === ($new[$id] ?? null)) {
                continue;
            }
            if (($now[$id] ?? null) !== $was) {
                return false;
            }
            // That a new section is not in it may have other reasons.
            $found = $found || $was !== null;
        }

        return $found;
    }

    /**
     * A layout without the ids of its sections.
     *
     * @param  list<array<string, mixed>>  $tree
     */
    private static function bare(array $tree): string
    {
        $strip = static function (array $nodes) use (&$strip): array {
            return array_map(static fn (array $node): array => ['children' => $strip($node['children'])] + array_diff_key($node, ['id' => true]), $nodes);
        };

        return json_encode(self::sorted($strip($tree)), JSON_THROW_ON_ERROR);
    }

    /**
     * What is in each section, by its id.
     *
     * @param  list<array<string, mixed>>  $tree
     * @return array<string, string>
     */
    private static function parts(array $tree): array
    {
        $parts = [];
        foreach ($tree as $node) {
            $parts[$node['id']] = json_encode(self::sorted(array_diff_key($node, ['id' => true, 'children' => true])), JSON_THROW_ON_ERROR);
            $parts += self::parts($node['children']);
        }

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
