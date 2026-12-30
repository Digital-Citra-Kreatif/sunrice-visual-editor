<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Validation\ValidationException;

final class Responsive
{
    /** The longest description a picture in a layout may have. */
    public const ALT = 300;

    private const RULES = [
        'spacing' => ['', 'padding', ['compact' => '.75rem', 'normal' => '1.5rem', 'roomy' => '3rem 1.5rem']],
        'align' => ['', 'text-align', ['start' => 'start', 'center' => 'center', 'end' => 'end']],
        'scale' => [' > :is(h1,h2,h3)', 'font-size', ['small' => '1.25rem', 'medium' => '1.75rem', 'large' => '2.5rem']],
        'columns' => [' > .cards', 'grid-template-columns', ['one' => 'minmax(0,1fr)', 'two' => 'repeat(2,minmax(0,1fr))', 'three' => 'repeat(3,minmax(0,1fr))']],
        'gap' => [' > .cards', 'gap', ['small' => '.5rem', 'medium' => '1rem', 'large' => '2rem']],
        'fit' => [' > img', 'object-fit', ['contain' => 'contain;aspect-ratio:16/9', 'cover' => 'cover;aspect-ratio:16/9']],
    ];

    /** @return array<string,int|null> */
    public static function widths(): array
    {
        $tablet = config('sunrice-visual-editor.layout.tablet', 1023);
        $phone = config('sunrice-visual-editor.layout.phone', 767);
        if (! is_int($tablet) || ! is_int($phone) || $phone < 320 || $phone >= $tablet || $tablet > 1440) {
            throw ValidationException::withMessages(['layout' => __('The screen sizes of this site are not set up well. Ask your developer.')]);
        }

        return ['base' => null, 'tablet' => $tablet, 'phone' => $phone];
    }

    /** @param array<string,mixed> $data
     * @return array<string,mixed>
     */
    public static function validate(array $data, string $type): array
    {
        $extra = array_intersect_key($data, ['hidden' => true, 'styles' => true, 'alt' => true, 'decorative' => true]);
        if ($extra === []) {
            return [];
        }
        $invalid = fn () => ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
        if (config('sunrice-visual-editor.layout.inline') !== true
            || ! is_bool($extra['hidden'] ?? false)
            || ($type !== 'image' && (isset($extra['decorative']) || isset($extra['alt'])))
            || ! is_bool($extra['decorative'] ?? false)
            || ! is_string($extra['alt'] ?? '') || mb_strlen($extra['alt'] ?? '') > self::ALT
            || ! is_array($extra['styles'] ?? []) || in_array(null, $extra, true)) {
            throw $invalid();
        }
        $widths = self::widths();
        foreach ($extra['styles'] ?? [] as $size => $tokens) {
            if (! array_key_exists($size, $widths) || ! is_array($tokens) || $tokens === []) {
                throw $invalid();
            }
            foreach ($tokens as $key => $value) {
                if (! is_string($value) || ! isset(self::RULES[$key][2][$value])
                    || ($key === 'spacing' && $size === 'base')
                    || ($key === 'scale' && $type === 'image')
                    || ($key === 'fit' && $type !== 'image')
                    || (in_array($key, ['columns', 'gap'], true) && $type !== 'card-group')) {
                    throw $invalid();
                }
            }
        }

        return $extra;
    }

    /** @param array<string,mixed> $node
     * @param  array<string,array<string,string>>  $rules
     */
    public static function decorate(array &$node, array &$rules): void
    {
        if (isset($node['element'])) {
            if (isset($node['emblem'])) {
                $node['mark'] = BrandAssets::emblem($node['emblem']);
            }
            if (isset($node['fonts'])) {
                $families = explode(',', $node['fonts']);
                foreach ($families as $family) {
                    $rules['base']['font-'.$family] ??= BrandAssets::css($family);
                }
                $node['fontClass'] = ' sv-body-'.$families[0].(isset($families[1]) ? ' sv-title-'.$families[1] : '');
            }
            if (isset($node['edition'])) {
                $rules['base']['edition'] = Editions::css($node['edition']);
            }
            if (isset($node['flow'])) {
                if ($node['flow'] !== 'rail') {
                    $rules['base']['flow'] ??= (string) file_get_contents(__DIR__.'/../../resources/css/flow.css');
                }
                $node['rail'] = in_array($node['flow'], FragmentStyle::RAILS, true);
            }
            if (isset($node['masthead'])) {
                $rules['base']['masthead'] ??= (string) file_get_contents(__DIR__.'/../../resources/css/masthead.css');
                $node['menu'] = self::menu(array_slice($node['children'], ($node['children'][0]['element'] ?? null) === 'a' ? 1 : 0));
            }
            if (in_array($node['element'], ['header', 'nav'], true) && ! isset($node['masthead'])) {
                $node['children'] = self::buttons($node['children'], self::named($node['children']));
            }
            if (isset($node['fold']) && (count($node['children']) < 2 || ($node['children'][0]['hidden'] ?? false) || self::menu([$node['children'][0]]) !== [])) {
                unset($node['fold']);
            }
            if (isset($node['cover'])) {
                $rules['base']['cover'] ??= (string) file_get_contents(__DIR__.'/../../resources/css/cover.css');
            }
            if (isset($node['sources'])) {
                // Keep the image itself as the flex/grid item, as on the editing canvas.
                $rules['base']['picture'] = '.sve-layout.sve-inline-page .sve-sheet picture.sv-responsive-picture{display:contents}';
            }
            $selector = '.sve-layout.sve-inline-page .sve-sheet .sv-element.sv-e-'.$node['id'];
            $css = '';
            $layers = [...($node['cascade'] ?? []), [0, null, $node['paint']]];
            if (isset($node['edits'])) {
                ['phone' => $phone, 'tablet' => $tablet] = self::widths();
                foreach (['all' => [0, null], 'phone' => [0, $phone], 'tablet' => [$phone + 1, $tablet], 'desktop' => [$tablet + 1, null]] as $scope => [$from, $to]) {
                    if (isset($node['edits'][$scope])) {
                        $layers[] = [$from, $to, $node['edits'][$scope]];
                    }
                }
            }
            if (isset($node['sized'])) {
                $css .= self::ratios($node, $selector);
            }
            foreach ($layers as [$min,$max,$paint]) {
                $properties = [];
                foreach ($paint as $name => $tokens) {
                    $properties[] = $name.':'.str_replace('vw', 'cqw', FragmentStyle::format($tokens));
                }
                $block = $selector.'{'.implode(';', $properties).'}';
                $query = array_filter([$min ? "(min-width:{$min}px)" : null, $max !== null ? "(max-width:{$max}px)" : null]);
                $css .= $query ? '@media '.implode(' and ', $query).'{'.$block.'}' : $block;
            }
            $rules['base']['element-'.$node['id']] = $css;
        }
        $node['classes'] = 'space-'.$node['spacing'];
        if (isset($node['version'])) {
            $node['classes'] .= ' preset-'.$node['type'].' edition-'.$node['version'];
        }
        foreach ($node['styles'] ?? [] as $size => $tokens) {
            if (! is_string($size)) {
                throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
            }
            foreach ($tokens as $key => $value) {
                [$suffix, $property, $values] = self::RULES[$key];
                $class = "sv-$size-$key-$value";
                $node['classes'] .= ' '.$class;
                $rules[$size][$class] = ".sve-layout .$class".$suffix.'{'.$property.':'.$values[$value].'}';
            }
        }
        foreach ($node['children'] as &$child) {
            self::decorate($child, $rules);
        }
    }

    /**
     * The shape of a photo before it has loaded, as its width and height attributes would give it:
     * the frame's reset takes those away.
     *
     * @param  array<string,mixed>  $node
     */
    private static function ratios(array $node, string $selector): string
    {
        $shape = static fn (?array $image): string => ($image['width'] ?? 0) > 0 && ($image['height'] ?? 0) > 0
            ? $selector.'{aspect-ratio:auto '.(int) $image['width'].'/'.(int) $image['height'].'}' : '';
        ['phone' => $phone, 'tablet' => $tablet] = self::widths();
        $css = $shape($node['image']);
        foreach (['tablet' => '(min-width:'.($phone + 1)."px) and (max-width:{$tablet}px)", 'phone' => "(max-width:{$phone}px)"] as $device => $query) {
            if (($rule = $shape($node['ratios'][$device] ?? null)) !== '') {
                $css .= "@media {$query}{{$rule}}";
            }
        }

        return $css;
    }

    /** @param array<string,array<string,string>> $rules */
    public static function css(array $rules): string
    {
        if ($rules === []) {
            return '';
        }
        $css = '';
        foreach (self::widths() as $size => $width) {
            if (isset($rules[$size])) {
                $block = implode('', $rules[$size]);
                $css .= $width === null ? $block : "@media(max-width:{$width}px){".$block.'}';
            }
        }

        return $css;
    }

    /**
     * Gives the menu buttons of a header its links, once each.
     *
     * @param  list<array<string,mixed>>  $nodes
     * @param  list<array{href:string,label:string}>  $links
     * @return list<array<string,mixed>>
     */
    private static function buttons(array $nodes, array $links): array
    {
        foreach ($nodes as &$node) {
            if (($node['menu'] ?? null) === true) {
                // A navigation in a header comes later, and its button has the links of the whole header.
                $node['links'] ??= array_values(array_unique($links, SORT_REGULAR));
            }
            $node['children'] = self::buttons($node['children'], $links);
        }

        return $nodes;
    }

    /**
     * The links for the menu of a header. Its logo and its button lead to a place that a navigation names as well:
     * the menu needs only the one that says where it leads.
     *
     * @param  list<array<string,mixed>>  $nodes
     * @return list<array{href:string,label:string}>
     */
    private static function named(array $nodes): array
    {
        $listed = [];
        $collect = static function (array $nodes) use (&$collect, &$listed): void {
            foreach ($nodes as $node) {
                if ($node['hidden'] ?? false) {
                    continue;
                }
                if (($node['element'] ?? null) === 'nav') {
                    array_push($listed, ...self::menu([$node], false, true));
                } else {
                    $collect($node['children']);
                }
            }
        };
        $collect($nodes);
        $places = array_diff(array_column($listed, 'href'), ['#']);

        $links = self::menu($nodes, false, true);
        // The name of the site without an address says nothing among the pages. It is what a header starts with:
        // after a logo or a name that is no link, the first link is one to keep.
        $start = $nodes;
        while (($start[0] ?? null) !== null && ($start[0]['element'] ?? null) !== 'a' && $start[0]['children'] !== []) {
            $start = $start[0]['children'];
        }
        if ($listed !== [] && ($start[0]['element'] ?? null) === 'a' && $start[0]['href'] === '' && ($links[0]['href'] ?? null) === '' && ! in_array($links[0], $listed, true)) {
            array_shift($links);
        }

        return array_values(array_filter($links, static fn (array $link): bool => in_array($link, $listed, true) || $link['href'] === '' || ! in_array($link['href'], $places, true)));
    }

    /**
     * Mobile links reuse the validated destinations, never the source DOM or its IDs. `$open` takes those along
     * that have no address yet: the header shows them as words, and so does its menu.
     *
     * @param  list<array<string,mixed>>  $nodes
     * @return list<array{href:string,label:string}>
     */
    private static function menu(array $nodes, bool $skips = true, bool $open = false): array
    {
        $links = [];
        foreach ($nodes as $node) {
            // “Skip to content” is for the keyboard, and no page of the menu.
            if (($node['hidden'] ?? false) || (! $skips && isset($node['skip']))) {
                continue;
            }
            if (($node['element'] ?? null) === 'a' && ($node['href'] !== '' || ($open && trim($node['label']) !== ''))) {
                $links[] = ['href' => $node['href'], 'label' => $node['label']];
            }
            array_push($links, ...self::menu($node['children'], $skips, $open));
        }

        return $links;
    }
}
