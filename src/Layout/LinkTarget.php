<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

/**
 * Where a link of a layout may lead. A closed list, written in one way only:
 * a page of this site, another site over https, an email address or a phone
 * number. resources/js/layout/links.ts tidies what people type into this form;
 * tests/fixtures/links.json holds both to the same answers.
 */
final class LinkTarget
{
    /** What a person is told when a link is none of these. */
    public static function help(): string
    {
        return __('Use a page of this site (/visit), a web address (https://…), an email address or a phone number.');
    }

    private const MAX = 500;

    public static function valid(mixed $href): bool
    {
        if (! is_string($href) || strlen($href) > self::MAX) {
            return false;
        }

        return self::page($href) || self::web($href) || self::email($href) || preg_match('/^tel:\+?[0-9]{3,20}$/D', $href) === 1;
    }

    /** A place on the same page, made by the import. */
    public static function anchor(mixed $href): bool
    {
        return is_string($href) && preg_match('/^#sv-target-[1-9][0-9]{0,2}$/D', $href) === 1;
    }

    /** The link's attributes for a tag. A label that has no destination yet gets none, and can't be followed. */
    public static function attributes(string $href): string
    {
        if ($href === '') {
            return '';
        }

        return ' href="'.e($href).'"'.(str_starts_with($href, 'https:') ? ' target="_blank" rel="noopener noreferrer"' : '');
    }

    private static function page(string $href): bool
    {
        return strlen($href) <= 240 && preg_match('~^/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]*$~D', $href) === 1;
    }

    // A named host only: no user name, address in numbers, or character a browser would read another way.
    private static function web(string $href): bool
    {
        return preg_match('~^https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])(?::([1-9][0-9]{0,4}))?(?:[/?#](?:[a-zA-Z0-9._\~!$()*+,;:@/?#&=-]|%[a-fA-F0-9]{2})*)?$~D', $href, $m) === 1 && (int) ($m[1] ?? 0) <= 65535;
    }

    // One address, with a subject and text at most. A line break in the subject could add recipients.
    private static function email(string $href): bool
    {
        return preg_match('~^mailto:[a-zA-Z0-9._+-]{1,64}@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,24}(?:\?(?:subject|body)=(?:[a-zA-Z0-9._\~!$()*+,;:@/?-]|%[a-fA-F0-9]{2})*(?:&(?:subject|body)=(?:[a-zA-Z0-9._\~!$()*+,;:@/?-]|%[a-fA-F0-9]{2})*)?)?$~D', $href) === 1
            && preg_match('~[?&]subject=[^&]*%0[ad]~i', $href) !== 1;
    }
}
