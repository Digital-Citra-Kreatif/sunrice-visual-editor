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

    /** Only deployer-owned public assets. No project paths or URLs. */
    public static function css(?string $only = null): string
    {
        $faces = config('sunrice-visual-editor.layout.fonts', []);
        if (! is_array($faces) || count($faces) > 16) {
            return '';
        }
        $css = '';
        $seen = [];
        foreach ($faces as $face) {
            if (! is_array($face) || ! self::validFonts($face['family'] ?? null) || str_contains($face['family'], ',')
                || ! is_string($face['sha256'] ?? null) || ! preg_match('/^[a-f0-9]{64}$/D', $face['sha256'])
                || ! is_string($face['weight'] ?? null) || ! preg_match('/^[1-9]00(?: [1-9]00)?$/D', $face['weight'])) {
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
        if (! is_array($data) || count($data) < 4 || count($data) > 11) {
            return null;
        }
        [$box, $width, $height] = $data;
        $paths = array_slice($data, 3);
        if (! is_string($box) || ! preg_match('/^-?\d{1,4} -?\d{1,4} [1-9]\d{0,3} [1-9]\d{0,3}$/D', $box)
            || ! is_int($width) || ! is_int($height) || min($width, $height) < 8 || max($width, $height) > 128
        ) {
            return null;
        }
        foreach ($paths as $path) {
            if (! is_array($path) || count($path) !== 4) {
                return null;
            }
            [$d, $fill, $stroke, $size] = $path;
            if (! is_string($d) || ! preg_match('/^[Mm][MmLlHhVvCcSsQqTtAaZz0-9., +\x2d]{1,2047}$/D', $d)
                || preg_match('/[0-9]{6}/', $d) || ! is_int($size) || $size < 0 || $size > 160) {
                return null;
            }
            foreach ([$fill, $stroke] as $color) {
                if (! is_string($color) || ! preg_match('/^(?:none|currentColor|#[a-fA-F0-9]{3}(?:[a-fA-F0-9]{3})?)$/D', $color)) {
                    return null;
                }
            }
        }

        return [$box, $width, $height, $paths];
    }
}
