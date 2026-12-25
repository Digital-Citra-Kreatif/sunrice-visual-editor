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
}
