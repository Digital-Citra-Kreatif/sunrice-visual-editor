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

    public static function css(int $edition): string
    {
        return (string) file_get_contents(__DIR__.'/../../resources/css/edition-'.$edition.'.css');
    }
}
