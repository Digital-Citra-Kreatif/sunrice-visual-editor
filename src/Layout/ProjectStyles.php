<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

/** Developer-managed styles are copied as typed overrides, never as raw CSS or live references. */
final class ProjectStyles
{
    /** @return list<array{label:string,version:int,paint:array<string,list<int|float|string>>}> */
    public static function catalog(): array
    {
        $styles = config('sunrice-visual-editor.layout.project_styles');
        if (! is_array($styles) || count($styles) > 24 || ! FragmentImport::enabled(request())) {
            return [];
        }
        $result = [];
        foreach ($styles as $label => $style) {
            $version = $style['version'] ?? null;
            $values = $style['values'] ?? null;
            if (! is_string($label) || trim($label) === '' || mb_strlen($label) > 48
                || ! is_int($version) || $version < 1 || $version > 9999
                || ! is_array($values) || ! $values || count($values) > 16) {
                continue;
            }
            $paint = [];
            foreach ($values as $name => $value) {
                if (! is_string($name) || ! is_string($value) || strlen($value) > 160
                    || ! in_array($name, ['color', 'background-color', 'background-image', 'font-size', 'font-family',
                        'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-align',
                        'border-radius', 'border', 'box-shadow', 'padding', 'gap'], true)
                    || ($token = FragmentStyle::parse($name, $value)) === null || FragmentStyle::placed($name, $token)) {
                    continue 2;
                }
                $paint[$name] = $token;
            }
            if (FragmentStyle::valid($paint)) {
                $result[] = compact('label', 'version', 'paint');
            }
        }

        return $result;
    }
}
