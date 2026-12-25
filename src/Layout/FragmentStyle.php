<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

/** Closed value grammar shared by the isolated worker and revision validator. */
final class FragmentStyle
{
    // Structural presets are compiled locally. The source supplies no positioning rules.
    public const FLOWS = [
        'logos' => 'div', 'stories' => 'div', 'products' => 'div', 'slides' => 'div',
        'steps' => 'div', 'metrics' => 'div', 'records' => 'div', 'facts' => 'div',
        'feature' => 'div', 'stage' => 'div', 'services' => 'section', 'banner' => 'section',
        'directory' => 'footer', 'flush' => 'section', 'rail' => 'div',
    ];

    public const RAILS = ['logos', 'stories', 'products', 'slides', 'steps', 'rail'];

    /** The most columns and rows a part can be placed on. */
    private const LINES = ['grid-column' => 12, 'grid-row' => 24];

    private const CHOICES = [
        'display' => 'block inline-block grid flex inline-flex inline-grid none',
        'justify-self' => 'auto start end center stretch',
        'flex-direction' => 'row column row-reverse column-reverse',
        'flex-wrap' => 'wrap nowrap',
        'justify-content' => 'start end center flex-start flex-end space-between space-around space-evenly',
        'align-items' => 'start end center stretch baseline flex-start flex-end',
        'object-fit' => 'contain cover fill',
        'text-align' => 'left right center start end justify',
        'align-self' => 'auto start end center stretch baseline flex-start flex-end',
        'overflow-wrap' => 'normal anywhere break-word',
        'text-wrap' => 'wrap balance pretty',
        'white-space' => 'normal nowrap',
        'background-image' => 'none',
        'font-style' => 'normal italic',
        'text-decoration' => 'none underline',
        'text-transform' => 'uppercase lowercase capitalize none',
        'box-sizing' => 'border-box content-box',
    ];

    private const FONTS = ['georgia,serif', 'system-ui,sans-serif', 'arial,sans-serif', 'serif', 'sans-serif', 'monospace', 'system-ui', 'georgia', 'arial', 'georgia,times,serif', 'system-ui,arial,sans-serif', 'ui-sans-serif,system-ui,sans-serif', 'helvetica,arial,sans-serif'];

    /** @return list<int|float|string>|null */
    public static function parse(string $name, string $value): ?array
    {
        $v = strtolower(trim($value));
        if ($name === 'font-weight') {
            $v = match ($v) {
                'normal' => '400','bold' => '700',default => $v
            };
        }
        if (in_array($name, ['background-color', 'color', 'border-color', 'box-shadow', 'border', 'border-top', 'border-bottom', 'border-left', 'border-right'], true)) {
            $v = self::normalizeColor($v);
        }
        if (isset(self::CHOICES[$name]) && in_array($v, explode(' ', self::CHOICES[$name]), true)) {
            return ['choice', $v];
        }
        if ($name === 'font-family' && ($key = array_search(str_replace(' ', '', $v), self::FONTS, true)) !== false) {
            return ['font', $key];
        }
        if (in_array($name, ['background-color', 'color', 'border-color'], true) && self::color($v)) {
            return ['hex', substr($v, 1)];
        }
        if ($name === 'font-weight' && preg_match('/^[1-9]\d\d$/D', $v)) {
            return ['number', (int) $v];
        }
        if ($name === 'line-height' && is_numeric($v) && $v >= 0.8 && $v <= 3 && preg_match('/^\d?(?:\.\d{1,3})?$/D', $v)) {
            return ['number', 0 + $v];
        }
        // The space a browser puts around a line of text: it follows the text size on every screen.
        if (in_array($name, ['margin-top', 'margin-bottom'], true) && $v === '1em') {
            return ['em', 1];
        }
        if ($name === 'letter-spacing' && $v === '0em') {
            return ['em', 0];
        }
        if ($name === 'letter-spacing' && preg_match('/^(-?0?\.\d{1,3})em$/D', $v, $m) && $m[1] >= -0.1 && $m[1] <= 0.5) {
            return ['em', (float) $m[1] === 0.0 ? 0 : (float) $m[1]];
        }
        if ($name === 'background-image') {
            $v = preg_replace_callback('/^linear-gradient\\( *to +(top|right|bottom|left) *,/', static fn ($m) => 'linear-gradient('.['top' => 0, 'right' => 90, 'bottom' => 180, 'left' => 270][$m[1]].'deg,', $v);
            $v = preg_replace_callback('/(?<=[, ])rgba?\\([0-9., ]{1,40}\\)/', static fn ($m) => self::normalizeColor($m[0]), $v);
        }
        if ($name === 'background-image' && preg_match('/^linear-gradient\( *(\d{1,3})deg *, *([#a-z0-9]+) *, *([#a-z0-9]+) *\)$/D', $v, $m) && $m[1] <= 360) {
            $start = self::normalizeColor($m[2]);
            $end = self::normalizeColor($m[3]);
            if (self::color($start) && self::color($end)) {
                return ['gradient', (int) $m[1], substr($start, 1), substr($end, 1)];
            }
        }
        // More than two colours, each at its place.
        if ($name === 'background-image' && preg_match('/^linear-gradient\((\d{1,3})deg((?:,#[a-f0-9]{6}(?:[a-f0-9]{2})? \d{1,3}%){2,4})\)$/D', $v, $m) && $m[1] <= 360) {
            $stops = array_map(static fn (string $stop) => strtr(substr($stop, 1, -1), ' ', '-'), explode(',', substr($m[2], 1)));
            if (max(array_map(static fn (string $stop) => (int) substr((string) strstr($stop, '-'), 1), $stops)) <= 100) {
                return ['blend', (int) $m[1], ...$stops];
            }
        }
        if ($name === 'line-height' && preg_match('/^(\d{1,3})px$/D', $v, $m) && $m[1] >= 8 && $m[1] <= 240) {
            return ['px', (int) $m[1]];
        }
        if ($name === 'letter-spacing' && preg_match('/^(-?\d{1,2}(?:\.\d{1,2})?)px$/D', $v, $m) && $m[1] >= -4 && $m[1] <= 16) {
            return ['px', (float) $m[1] == (int) $m[1] ? (int) $m[1] : (float) $m[1]];
        }
        // Placed on the lines of its own container, never outside it. With the order that says what lies on top.
        if ((isset(self::LINES[$name]) && $v === 'auto') || (in_array($name, ['grid-template-columns', 'grid-template-rows'], true) && $v === 'none')) {
            return ['choice', $v];
        }
        if (isset(self::LINES[$name]) && preg_match('/^(\d{1,2}) (?:\/ )?(\d{1,2})$/D', $v, $m)
            && $m[1] >= 1 && $m[1] < $m[2] && $m[2] <= self::LINES[$name] + 1) {
            return ['lines', (int) $m[1], (int) $m[2]];
        }
        if ($name === 'z-index' && preg_match('/^\d$/D', $v)) {
            return ['number', (int) $v];
        }
        if ($name === 'opacity' && preg_match('/^(?:1|0?\.\d{1,2})$/D', $v) && $v >= 0.05) {
            return ['number', (float) $v === 1.0 ? 1 : (float) $v];
        }
        if ($name === 'grid-template-rows') {
            // A row as high as it says, or one that grows with the words in it.
            $rows = explode(' ', $v);
            $tokens = [];
            foreach ($rows as $row) {
                if (! preg_match('/^(?:(\d{1,5})px|minmax\((\d{1,5})px,(auto|\d{1,5}fr)\))$/D', $row, $m) || max((int) ($m[2] ?? $m[1]), (int) ($m[3] ?? 0)) > 20000) {
                    return null;
                }
                $tokens[] = isset($m[2]) ? ($m[3] === 'auto' ? (int) $m[2] : (int) $m[2].'-'.max(1, (int) $m[3]).'fr') : (int) $m[1].'px';
            }
            if (count($rows) <= self::LINES['grid-row']) {
                return ['rows', ...$tokens];
            }
        }
        if ($name === 'object-position' && preg_match('/^(100|\d{1,2})% (100|\d{1,2})%$/D', $v, $m)) {
            return ['focus', (int) $m[1], (int) $m[2]];
        }
        if ($name === 'grid-template-columns') {
            // Store hundredths to keep fractional tracks stable across JSON round trips.
            $tracks = preg_split('/ +/', preg_replace('/minmax\\( *0 *, *(\\d+(?:\\.\\d{1,2})?fr) *\\)/', '$1', $v));
            if (count($tracks) >= 2 && count($tracks) <= 4) {
                $weights = [];
                foreach ($tracks as $track) {
                    if (! preg_match('/^(\\d{1,2}(?:\\.\\d{1,2})?)fr$/D', $track, $match) || $match[1] < 0.1 || $match[1] > 12) {
                        $weights = [];
                        break;
                    }
                    $weights[] = (int) round((float) $match[1] * 100);
                }
                if ($weights) {
                    return count(array_unique($weights)) === 1 ? ['columns', count($weights)] : ['tracks', ...$weights];
                }
            }
            if (preg_match('/^1fr( 1fr){0,5}$/D', $v)) {
                return ['columns', substr_count($v, '1fr')];
            }
            if ($tracks !== false && count($tracks) <= self::LINES['grid-column'] && ! preg_grep('/^[1-9]\d{0,3}(?:fr|px)$/D', $tracks, PREG_GREP_INVERT)
                && max(array_map(intval(...), $tracks)) <= 1920) {
                return ['spans', ...$tracks];
            }
            $grid = str_replace(' ', '', $v);
            if (preg_match('/^repeat\(auto-fit,minmax\(min\(100%,(\d{2,3})px\),1fr\)\)$/D', $grid, $m) && $m[1] >= 80) {
                return ['fit', (int) $m[1]];
            }
            if (preg_match('/^repeat\(([1-6]),(?:minmax\(0,1fr\)|1fr)\)$/D', $grid, $m)) {
                return ['columns', (int) $m[1]];
            }
        }
        if (preg_match('/^border(?:-top|-bottom|-left|-right)?$/D', $name) && preg_match('/^(\d{1,2})px (solid|dashed|dotted) (#[a-f0-9]+)$/D', $v, $m) && $m[1] <= 16 && self::color($m[3])) {
            return ['edge', (int) $m[1], $m[2], substr($m[3], 1)];
        }
        if ($name === 'box-shadow' && preg_match('/^(-?\d{1,2})(?:px)? (-?\d{1,2})(?:px)? (\d{1,2})px (#[a-f0-9]+)$/D', $v, $m) && $m[3] <= 48 && self::color($m[4])) {
            return ['shadow', (int) $m[1], (int) $m[2], (int) $m[3], substr($m[4], 1)];
        }
        $dimension = preg_match('/^(?:min-|max-)?(?:width|height)$/D', $name);
        if ($dimension && $v === 'auto') {
            return ['choice', 'auto'];
        }
        if ($dimension && preg_match('/^(\d{1,3})(%|ch|vh)$/D', $v, $m) && $m[1] <= 100) {
            return [$m[2], (int) $m[1]];
        }
        $font = $name === 'font-size';
        if (! $dimension && ! $font && ! preg_match('/^(?:(?:margin|padding)(?:-top|-bottom|-left|-right)?|(?:row-|column-)?gap|border-radius)$/D', $name)) {
            return null;
        }
        if (preg_match('/^(\d{1,3}(?:\.\d{1,2})?|\.\d{1,2})vw$/D', $v, $m)
            && ! $font && $m[1] <= ($dimension ? 100 : 16)) {
            return ['vw', (float) $m[1] == (int) $m[1] ? (int) $m[1] : (float) $m[1]];
        }
        if (! $font && ! $dimension && preg_match('/^(\d{1,3})%$/D', $v, $m) && $m[1] <= 100) {
            return ['%', (int) $m[1]];
        }
        $max = $dimension ? 1920 : ($font ? 160 : 320);
        $min = $font ? 8 : 0;
        if (preg_match('/^clamp\((\d{1,4})px, *(\d{1,2}(?:\.\d{1,2})?)vw, *(\d{1,4})px\)$/D', $v, $m) && $m[1] >= $min && $m[1] <= $m[3] && $m[3] <= $max && $m[2] <= ($name === 'min-height' ? 90 : 30)) {
            return ['fluid', (int) $m[1], (float) $m[2] == (int) $m[2] ? (int) $m[2] : (float) $m[2], (int) $m[3]];
        }
        $parts = explode(' ', $v);
        if (count($parts) > match ($name) {
            'padding','margin','border-radius' => 4,
            'gap' => 2,
            default => 1,
        }) {
            return null;
        }
        $result = ['px'];
        foreach ($parts as $p) {
            if ($p === 'auto' && str_starts_with($name, 'margin')) {
                $result[] = 'auto';
            } elseif ($p === '0' && ! $font) {
                $result[] = 0;
            } elseif (preg_match('/^(\d{0,3}\.\d{1,3}|\d{1,3})rem$/D', $p, $m) && (float) $m[1] * 16 >= $min && (float) $m[1] * 16 <= $max) {
                $result[] = (int) round((float) $m[1] * 16);
            } elseif (preg_match('/^(\d{1,4})px$/D', $p, $m) && $m[1] >= $min && $m[1] <= $max) {
                $result[] = (int) $m[1];
            } else {
                return null;
            }
        }

        return $result;
    }

    private static function normalizeColor(string $value): string
    {
        if (preg_match('/^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])$/D', $value, $digits)) {
            return '#'.$digits[1].$digits[1].$digits[2].$digits[2].$digits[3].$digits[3].$digits[4].$digits[4];
        }
        $names = ['white' => '#ffffff', 'black' => '#000000', 'transparent' => '#00000000', 'red' => '#ff0000', 'blue' => '#0000ff', 'green' => '#008000'];
        if (isset($names[$value])) {
            return $names[$value];
        }
        if (! preg_match('/(?:^| )rgb(a?)\( *(\d{1,3}) *, *(\d{1,3}) *, *(\d{1,3})(?: *, *(0?\.\d{1,3}|0|1))? *\)$/D', $value, $m)
            || max($m[2], $m[3], $m[4]) > 255 || ($m[1] === 'a') !== isset($m[5])) {
            return $value;
        }
        $hex = sprintf('#%02x%02x%02x', $m[2], $m[3], $m[4]);
        if (isset($m[5])) {
            $hex .= sprintf('%02x', (int) round((float) $m[5] * 255));
        }

        return substr($value, 0, -strlen(ltrim($m[0]))).$hex;
    }

    private static function color(string $value): bool
    {
        return (bool) preg_match('/^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/D', $value);
    }

    /** @param list<int|float|string> $t */
    public static function format(array $t): string
    {
        [, $a,$b,$c,$d] = $t + ['', '', '', '', ''];

        return match ($t[0]) {
            'choice','number' => (string) $a,
            'font' => is_int($a) ? (self::FONTS[$a] ?? '') : '',
            'hex' => '#'.$a,
            'edge' => "{$a}px $b #$c",
            'focus' => "{$a}% {$b}%",
            'shadow' => "{$a}px {$b}px {$c}px #$d",
            'gradient' => "linear-gradient({$a}deg,#$b,#$c)",
            'lines' => "$a / $b",
            'rows' => implode(' ', array_map(static fn ($x) => is_int($x) ? "minmax({$x}px,auto)" : (str_ends_with((string) $x, 'fr') ? 'minmax('.str_replace('-', 'px,', (string) $x).')' : $x), array_slice($t, 1))),
            'spans' => implode(' ', array_map(static fn ($x) => str_ends_with((string) $x, 'fr') ? "minmax(0,$x)" : $x, array_slice($t, 1))),
            'blend' => "linear-gradient({$a}deg,".implode(',', array_map(static fn ($x) => '#'.strtr((string) $x, '-', ' ').'%', array_slice($t, 2))).')',
            'fluid' => "clamp({$a}px,{$b}vw,{$c}px)",
            'fit' => "repeat(auto-fit,minmax(min(100%,{$a}px),1fr))",
            'tracks' => implode(' ', array_map(static fn ($x) => is_int($x) ? 'minmax(0,'.($x / 100).'fr)' : '', array_slice($t, 1))),
            'columns' => "repeat($a,minmax(0,1fr))",
            'px' => implode(' ', array_map(fn ($x) => $x === 'auto' ? 'auto' : $x.'px', array_slice($t, 1))),
            default => $a.$t[0],
        };
    }

    public static function validCascade(mixed $layers): bool
    {
        if (! is_array($layers) || ! array_is_list($layers) || count($layers) > 32) {
            return false;
        }
        foreach ($layers as $layer) {
            if (! is_array($layer) || ! array_is_list($layer) || count($layer) !== 3) {
                return false;
            }
            [$min,$max,$paint] = $layer;
            if (! is_int($min) || $min < 0 || $min > 9999 || ($max !== null && (! is_int($max) || $max < $min || $max > 9999)) || ! $paint || ! self::valid($paint)) {
                return false;
            }
        }

        return true;
    }

    public static function validEdits(mixed $groups): bool
    {
        if (! is_array($groups) || ! $groups || array_diff_key($groups, array_flip(['all', 'phone', 'tablet', 'desktop']))) {
            return false;
        }
        foreach ($groups as $paint) {
            if (! $paint || ! self::valid($paint)) {
                return false;
            }
        }

        return true;
    }

    // Recompile and parse again to reject forged tags, units, arity or values.
    /**
     * Places, layers and what else only pages of edition 3 have: their sections hold what lies in them,
     * and other pages have nothing that would.
     *
     * @param  list<int|float|string>  $tokens
     */
    public static function placed(string $name, array $tokens): bool
    {
        return isset(self::LINES[$name]) || in_array($name, ['grid-template-rows', 'justify-self', 'white-space', 'z-index', 'opacity'], true)
            || in_array($tokens[0] ?? null, ['spans', 'blend'], true)
            || (in_array($name, ['display', 'grid-template-columns'], true) && $tokens === ['choice', 'none']);
    }

    public static function valid(mixed $map): bool
    {
        if (! is_array($map) || count($map) > 32) {
            return false;
        }
        foreach ($map as $name => $tokens) {
            if (! is_string($name) || strlen($name) > 32 || ! is_array($tokens) || ! array_is_list($tokens) || count($tokens) < 2 || ! is_string($tokens[0])
                || count($tokens) > (['rows' => 25, 'spans' => 13, 'blend' => 6][$tokens[0]] ?? 5)) {
                return false;
            }
            foreach ($tokens as $part) {
                if ((is_float($part) && ! is_finite($part)) || ! is_int($part) && ! is_float($part) && (! is_string($part) || strlen($part) > 32)) {
                    return false;
                }
            }
            if (self::parse($name, self::format($tokens)) !== $tokens) {
                return false;
            }
        }

        return true;
    }
}
