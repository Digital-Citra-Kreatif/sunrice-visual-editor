<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

/**
 * How the presets of an imported page are drawn. A page keeps the edition it was
 * imported with, so an improvement never moves a page somebody already made. One
 * without an edition is drawn as before editions existed, to the byte.
 */
final class Editions
{
    /** Add to this list and give the new one its own stylesheet. Never change a stylesheet that is out. */
    public const KNOWN = [2, 3];

    /**
     * Whether the frames of a page are all of one edition. Only the stylesheet of one is printed, so a frame of
     * another would do without the rules that keep its parts inside it. The import makes one frame, and the
     * canvas only copies it: a page with two was put together by hand.
     *
     * @param  list<array<string,mixed>>  $tree
     */
    public static function single(array $tree): bool
    {
        return count(array_unique(array_column($tree, 'edition'))) < 2;
    }

    public static function css(int $edition): string
    {
        return (string) file_get_contents(__DIR__.'/../../resources/css/edition-'.$edition.'.css');
    }
}
