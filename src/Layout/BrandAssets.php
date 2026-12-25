<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

/** Also loaded by the standalone fragment worker. */
final class BrandAssets
{
    public static function validFonts(mixed $value): bool
    {
        return is_string($value) && preg_match('/^[a-z][a-z0-9-]{0,47}(?:,[a-z][a-z0-9-]{0,47})?$/D', $value) === 1;
    }

    /**
     * The font families a layout names.
     *
     * @param  list<array<string,mixed>>  $tree
     * @return list<string>
     */
    public static function families(array $tree): array
    {
        return array_values(array_unique(array_merge(...array_map(static fn (string $fonts): array => explode(',', $fonts), array_column($tree, 'fonts')))));
    }

    /** @return list<array<string,mixed>> */
    public static function faces(): array
    {
        $faces = config('sunrice-visual-editor.layout.fonts', []);
        if (! is_array($faces) || count($faces) > 16) {
            return [];
        }
        $valid = [];
        foreach ($faces as $face) {
            if (! is_array($face) || ! self::validFonts($face['family'] ?? null) || str_contains($face['family'], ',')
                || ! is_string($face['sha256'] ?? null) || ! preg_match('/^[a-f0-9]{64}$/D', $face['sha256'])
                || ! is_string($face['weight'] ?? null) || ! preg_match('/^[1-9]00(?: [1-9]00)?$/D', $face['weight'])) {
                continue;
            }
            $valid[] = $face;
        }

        return $valid;
    }

    /**
     * Whether visitors get the file of a face. One that was fetched for the site has to
     * be in its own directory; one a developer put there may be a link, as deploys make.
     *
     * @param  array<string,mixed>  $face
     */
    public static function served(array $face): bool
    {
        return ($face['auto'] ?? false) === true ? FontImport::available($face['sha256']) : is_file(public_path('sve-fonts/'.$face['sha256'].'.woff2'));
    }

    public static function css(?string $only = null): string
    {
        $css = '';
        $seen = [];
        foreach (self::faces() as $face) {
            if (($face['auto'] ?? false) === true && ! FontImport::available($face['sha256'])) {
                continue;
            }
            $family = $face['family'];
            if ($only !== null && $family !== $only) {
                continue;
            }
            if (! isset($seen[$family])) {
                $seen[$family] = true;
                $css .= ".sve-layout.sve-inline-page .sve-sheet .sv-element.sv-body-{$family}{font-family:svf-{$family},system-ui,sans-serif!important}"
                .".sve-layout.sve-inline-page .sve-sheet .sv-title-{$family} :is(h1,h2,h3){font-family:svf-{$family},system-ui,sans-serif!important}";
            }
            $css .= "@font-face{font-family:svf-{$family};font-weight:{$face['weight']};font-display:swap;src:url('/sve-fonts/{$face['sha256']}.woff2') format('woff2')}";
        }

        return $css;
    }

    /** @return array<mixed>|null */
    public static function emblem(mixed $raw): ?array
    {
        if (! is_string($raw) || strlen($raw) > 4096) {
            return null;
        }
        $data = json_decode($raw, false, 5);
        if (! is_array($data) || count($data) < 4 || count($data) > 27) {
            return null;
        }
        // “none” after it: the drawing is pulled as wide and as high as its place, like a wave along a section.
        [$box, $width, $height] = $data;
        $paths = array_slice($data, 3);
        if (! is_string($box) || ! preg_match('/^-?\d{1,4}(?:\.\d{1,2})? -?\d{1,4}(?:\.\d{1,2})? [1-9]\d{0,3}(?:\.\d{1,2})? [1-9]\d{0,3}(?:\.\d{1,2})?(?: none)?$/D', $box)
            || ! is_int($width) || ! is_int($height) || min($width, $height) < 8 || max($width, $height) > 128
        ) {
            return null;
        }
        foreach ($paths as $i => $path) {
            if (! is_array($path) || ! in_array(count($path), [4, 6], true)) {
                return null;
            }
            [$d, $fill, $stroke, $size] = $path;
            if (! is_string($d) || ! preg_match('/^[Mm][MmLlHhVvCcSsQqTtAaZz0-9., +\x2d]{1,2047}$/D', $d)
                || preg_match('/[0-9]{6}/', $d) || ! is_int($size) || $size < 0 || $size > 160) {
                return null;
            }
            if (count($path) === 6 && (! is_string($path[4]) || ! self::transforms($path[4]) || ! in_array($path[5], ['nonzero', 'evenodd'], true))) {
                return null;
            }
            if (is_string($fill) && str_contains($fill, '|')) {
                $gradient = self::gradient($fill);
                if ($gradient === null) {
                    return null;
                }
                $paths[$i][6] = $gradient;
                $fill = 'none';
            }
            foreach ([$fill, $stroke] as $color) {
                if (! is_string($color) || ! preg_match('/^(?:none|currentColor|#[a-fA-F0-9]{3}(?:[a-fA-F0-9]{3})?)$/D', $color)) {
                    return null;
                }
            }
        }

        return [$box, $width, $height, $paths];
    }

    private static function transforms(string $text): bool
    {
        if (strlen($text) > 192) {
            return false;
        }
        while ($text !== '') {
            if (! preg_match('/^(translate|scale|rotate|matrix)\(([-.0-9 ]{1,90})\)/', $text, $match)) {
                return false;
            }
            $args = explode(' ', $match[2]);
            $counts = match ($match[1]) {
                'matrix' => [6], 'rotate' => [1, 3], default => [1, 2],
            };
            if (! in_array(count($args), $counts, true)) {
                return false;
            }
            foreach ($args as $arg) {
                if (! preg_match('/^-?(?:\d{1,4}(?:\.\d{1,5})?|\.\d{1,5})$/D', $arg)) {
                    return false;
                }
            }
            $text = substr($text, strlen($match[0]));
        }

        return true;
    }

    /** @return array<mixed>|null */
    private static function gradient(string $paint): ?array
    {
        $parts = explode('|', $paint);
        $type = array_shift($parts);
        if (! in_array($type, ['linear', 'radial'], true)) {
            return null;
        }
        $coords = array_splice($parts, 0, $type === 'linear' ? 4 : 3);
        if (count($parts) < 2 || count($parts) > 6) {
            return null;
        }
        $stops = [];
        foreach ($parts as $part) {
            $pair = explode(':', $part);
            if (count($pair) !== 2 || ! preg_match('/^(?:currentColor|#[a-fA-F0-9]{3}(?:[a-fA-F0-9]{3})?)$/D', $pair[1])) {
                return null;
            }
            $stops[] = $pair;
        }
        foreach ([...$coords, ...array_column($stops, 0)] as $value) {
            if (! preg_match('/^(?:100|\d{1,2}(?:\.\d)?)%$/D', $value)) {
                return null;
            }
        }

        return [$type, $coords, $stops];
    }
}
