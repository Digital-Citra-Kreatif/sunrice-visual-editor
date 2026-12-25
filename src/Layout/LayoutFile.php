<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Closure;
use RuntimeException;

/**
 * A published page layout on its way to another site. Three kinds of lines:
 * a signature, what it signs (the layout, and the hash of each picture), and
 * one line for every picture, so that only one of them is ever in memory.
 */
final class LayoutFile
{
    private const FORMAT = 'sunrice-layout-1';

    /** What is said about a file that is signed as it should be, but not made by ExportLayout. */
    public const MALFORMED = 'The signature is right, but the file does not hold a complete page layout. Export the page again with visual-editor:export-layout, with the same version of the visual editor on both sites. Nothing was stored.';

    /** Bytes of the second line: a layout is at most 256 KB, and what is said about it a little more. */
    private const MANIFEST = 1048576;

    /** Bytes of one picture. The media library has a limit of its own. */
    public const PICTURE = 33554432;

    /**
     * Whether this site shows imported pages it received. They were made and
     * reviewed on another copy: nothing is imported or edited here.
     */
    public static function receives(): bool
    {
        return config('sunrice-visual-editor.layout_receive') === true && config('sunrice-visual-editor.layout.inline') === true;
    }

    /** The key both sites have. */
    public static function key(): string
    {
        $key = config('sunrice-visual-editor.layout_transfer_key');

        return is_string($key) && strlen($key) >= 32 ? $key
            : throw new RuntimeException('Set SUNRICE_VISUAL_EDITOR_LAYOUT_TRANSFER_KEY to the same random text of 32 characters or more on both sites. `openssl rand -hex 32` makes one.');
    }

    /**
     * @param  array<string, mixed>  $layout  with `pictures`, each naming its `id` and `sha256`
     * @param  Closure(int): string  $picture  the bytes of one of them
     */
    public static function write(string $path, array $layout, Closure $picture): void
    {
        $manifest = json_encode($layout, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $signature = self::signature($manifest);
        // Never over a file that is there, and readable to nobody else.
        $mask = umask(0077);
        $file = @fopen($path, 'xb');
        umask($mask);
        if ($file === false) {
            throw new RuntimeException('The file '.$path.' could not be made. Choose a name that does not exist yet, in a directory you can write to.');
        }
        $done = false;
        try {
            self::line($file, self::FORMAT.' '.$signature);
            self::line($file, $manifest);
            foreach ($layout['pictures'] as $item) {
                $bytes = $picture($item['id']);
                if (hash('sha256', $bytes) !== $item['sha256']) {
                    throw new RuntimeException('A picture changed while the file was made. Try again.');
                }
                self::line($file, base64_encode($bytes));
            }
            $done = fflush($file);
        } finally {
            fclose($file);
            if (! $done) {
                @unlink($path);
            }
        }
        if (! $done) {
            throw new RuntimeException('The file could not be written. Is the disk full?');
        }
    }

    /**
     * What a file holds, after its signature was checked: nothing in it is read before.
     *
     * @param  Closure(array<string, mixed>, Closure(array{sha256: string, ...}): string): void  $use  the layout, and the bytes of its next picture: ask for each once, in order
     */
    public static function read(string $path, Closure $use): void
    {
        $file = is_file($path) ? @fopen($path, 'rb') : false;
        if ($file === false) {
            throw new RuntimeException('The file '.$path.' could not be opened.');
        }
        try {
            $head = explode(' ', self::next($file, 128) ?? '');
            $manifest = self::next($file, self::MANIFEST);
            if ($head[0] !== self::FORMAT || $manifest === null) {
                throw new RuntimeException('This is not a layout file of this version of the visual editor. Make it with visual-editor:export-layout, with the same version on both sites.');
            }
            if (! hash_equals(self::signature($manifest), $head[1] ?? '')) {
                throw new RuntimeException('The signature is not right: the file was changed on the way, or the two sites have different transfer keys. Nothing was stored.');
            }
            $layout = json_decode($manifest, true);
            if (! self::complete($layout)) {
                throw new RuntimeException(self::MALFORMED);
            }
            $use($layout, static function (array $item) use ($file): string {
                $bytes = base64_decode(self::next($file, intdiv(self::PICTURE, 3) * 4 + 8) ?? '', true);
                if ($bytes === false || hash('sha256', $bytes) !== $item['sha256']) {
                    throw new RuntimeException('A picture in the file is damaged. Copy the file again. Nothing was stored.');
                }

                return $bytes;
            });
        } finally {
            fclose($file);
        }
    }

    /** Whether it has everything ExportLayout writes. What the sections say is for SectionRegistry to judge. */
    private static function complete(mixed $layout): bool
    {
        $texts = static fn (mixed $values, string ...$keys): bool => is_array($values) && array_all($keys, static fn (string $key): bool => is_string($values[$key] ?? null));
        $perhaps = static fn (mixed $values, string ...$keys): bool => array_all($keys, static fn (string $key): bool => is_string($values[$key] ?? ''));
        $list = static fn (mixed $values, Closure $sound): bool => is_array($values) && array_is_list($values) && array_all($values, $sound);
        $hash = static fn (mixed $value): bool => is_string($value) && preg_match('/^[a-f0-9]{64}$/D', $value) === 1;

        return $texts($layout, 'host', 'path', 'locale', 'release', 'published') && $perhaps($layout, 'name')
            && is_int($layout['schema'] ?? null) && is_bool($layout['imported'] ?? null)
            && strlen($layout['host']) <= 255 && self::date($layout['published'])
            && is_array($layout['fields'] ?? null) && array_all($layout['fields'], $hash)
            && $list($layout['fonts'] ?? null, static fn (mixed $face): bool => $texts($face, 'family', 'weight', 'sha256'))
            && $list($layout['pictures'] ?? null, static fn (mixed $item): bool => $texts($item, 'filename') && $perhaps($item, 'title', 'alt', 'shown')
                && is_int($item['id'] ?? null) && $item['id'] > 0 && $hash($item['sha256'] ?? null))
            && is_array($layout['tree'] ?? null)
            // Another version of the editor may write its sections another way: that has a message of its own.
            && ($layout['schema'] !== SectionRegistry::VERSION || self::sections($layout['tree']));
    }

    /** A date as ExportLayout writes it, in a time zone there is, and a year a database keeps. */
    private static function date(string $value): bool
    {
        if (preg_match('/^[12]\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d[+-](?:0\d|1[0-4]):[0-5]\d$/D', $value) !== 1) {
            return false;
        }
        $date = date_create_immutable_from_format(DATE_ATOM, $value);

        // 31 February is read as a day in March.
        return $date !== false && $date->format(DATE_ATOM) === $value && $date->getTimestamp() > 86400 && $date->getTimestamp() < 2 ** 31 - 86400;
    }

    private static function sections(mixed $nodes): bool
    {
        return is_array($nodes) && array_is_list($nodes) && array_all($nodes, static fn (mixed $node): bool => is_array($node) && is_string($node['type'] ?? null)
            && is_string($node['field'] ?? '')
            && is_array($node['sources'] ?? []) && array_all($node['sources'] ?? [], static fn (mixed $source): bool => is_array($source) && is_string($source['field'] ?? null))
            && self::sections($node['children'] ?? null));
    }

    private static function signature(string $manifest): string
    {
        return hash_hmac('sha256', self::FORMAT."\n".$manifest, self::key());
    }

    /** @param resource $file */
    private static function line($file, string $line): void
    {
        if (fwrite($file, $line."\n") !== strlen($line) + 1) {
            throw new RuntimeException('The file could not be written. Is the disk full?');
        }
    }

    /**
     * The next line, or null when there is none of that length.
     *
     * @param  resource  $file
     */
    private static function next($file, int $limit): ?string
    {
        $line = fgets($file, $limit + 2);

        return is_string($line) && str_ends_with($line, "\n") ? substr($line, 0, -1) : null;
    }
}
