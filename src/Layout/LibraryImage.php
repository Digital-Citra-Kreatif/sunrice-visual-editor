<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

/**
 * An image chosen from the CMS media library: "@media/12" where a layout
 * otherwise names a published image field. It names the media record and is
 * never an address. SunriceBridge finds the file, on every save, preview,
 * approval, publication and page view.
 */
final class LibraryImage
{
    /** Different library images in one layout. */
    public const LIMIT = 100;

    /** The media record a reference names; null for a field's name or anything else. */
    public static function id(mixed $field): ?int
    {
        return is_string($field) && preg_match('~^@media/([1-9][0-9]{0,14})$~D', $field, $match) === 1 ? (int) $match[1] : null;
    }

    /**
     * Whether an image may name this source: one of the page's image fields,
     * or a library record given twice the same.
     *
     * @param  array<string, string>  $fields
     */
    public static function accepts(string $field, mixed $media, array $fields): bool
    {
        $id = self::id($field);

        return $id === null ? ($fields[$field] ?? null) === 'image'
            : (is_int($media) || is_string($media)) && (string) $media === (string) $id;
    }

    /**
     * The library records a validated layout uses, on any device.
     *
     * @param  list<array<string, mixed>>  $tree
     * @return list<int>
     */
    public static function ids(array $tree): array
    {
        $ids = [];
        foreach ($tree as $node) {
            foreach ([$node['field'] ?? null, ...array_column($node['sources'] ?? [], 'field')] as $field) {
                if (($id = self::id($field)) !== null) {
                    $ids[$id] = $id;
                }
            }
            foreach (self::ids($node['children']) as $id) {
                $ids[$id] = $id;
            }
        }

        return array_values($ids);
    }

    /**
     * The page's own picture fields a layout uses, on any device.
     *
     * @param  list<array<string, mixed>>  $tree
     * @return list<string>
     */
    public static function fields(array $tree): array
    {
        return self::names($tree, true);
    }

    /**
     * The page's text fields a layout uses.
     *
     * @param  list<array<string, mixed>>  $tree
     * @return list<string>
     */
    public static function texts(array $tree): array
    {
        return self::names($tree, false);
    }

    /**
     * @param  list<array<string, mixed>>  $tree
     * @return list<string>
     */
    private static function names(array $tree, bool $pictures): array
    {
        $names = [];
        foreach ($tree as $node) {
            $fields = ($node['type'] === 'image') === $pictures ? [$node['field'] ?? null] : [];
            foreach ([...$fields, ...($pictures ? array_column($node['sources'] ?? [], 'field') : [])] as $field) {
                if (is_string($field) && self::id($field) === null) {
                    $names[] = $field;
                }
            }
            array_push($names, ...self::names($node['children'], $pictures));
        }

        return array_values(array_unique($names));
    }

    /**
     * The same layout with the picture IDs of another site. Where a field has another
     * picture there it gets 0, for LayoutRenderer::follow() to put in what is there.
     *
     * @param  list<array<string, mixed>>  $tree
     * @param  array<int, int>  $library  library pictures: the ID it has => the one it gets
     * @param  array<string, int>  $fields  the ID of the same picture in the page's own field
     * @return list<array<string, mixed>>
     */
    public static function renumber(array $tree, array $library, array $fields): array
    {
        $to = static function (string $field) use ($library, $fields): array {
            $known = self::id($field);

            return $known === null ? [$field, $fields[$field] ?? 0] : ['@media/'.$library[$known], $library[$known]];
        };
        foreach ($tree as &$node) {
            if ($node['type'] === 'image') {
                [$node['field'], $node['media']] = $to($node['field']);
            }
            foreach ($node['sources'] ?? [] as $device => $source) {
                [$node['sources'][$device]['field'], $node['sources'][$device]['id']] = $to($source['field']);
            }
            $node['children'] = self::renumber($node['children'], $library, $fields);
        }

        return $tree;
    }
}
