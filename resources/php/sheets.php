<?php

declare(strict_types=1);

use Sunrice\VisualEditor\Layout\FragmentStyle;

// Loaded only by the isolated fragment worker. Filenames are opaque lookup keys.
function unpackSheets(string &$input): array
{
    if (! str_starts_with($input, '{')) {
        return [];
    }
    $bundle = json_decode($input, true, 5);
    if (! is_string($bundle['html'] ?? null) || ! is_array($bundle['files'] ?? null) || ! array_is_list($bundle['files']) || count($bundle['files']) > 8) {
        reject('Choose up to eight CSS files.');
    }
    $input = $bundle['html'];
    $files = [];
    foreach ($bundle['files'] as $file) {
        $name = $file['name'] ?? null;
        if (! is_string($name) || ! preg_match('/^[a-z0-9_-][a-z0-9_.-]{0,95}\.css$/iD', $name) || ! is_string($file['css'] ?? null)) {
            reject('Use simple .css filenames.');
        }
        if (isset($files[$name])) {
            reject("Ambiguous filename $name. Rename one file and update its link.");
        }
        $files[$name] = $file['css'];
    }

    return $files;
}

function declarations(string $text, string $where, array &$warnings): array
{
    if (strlen($text) > 2048 || substr_count($text, ';') > 32) {
        reject("$where · shorten styles.");
    }
    $paint = [];
    foreach (explode(';', $text) as $line) {
        if (trim($line) === '') {
            continue;
        }
        if (! preg_match('/^([a-z-]{1,32})\s*:\s*([a-z0-9#.,%() -]{1,160})$/iD', trim($line), $parts) || preg_match('/(?:url|image|var|attr|expression)\s*\(/i', $line)) {
            reject("$where · remove unsafe or malformed CSS.");
        }
        $name = strtolower($parts[1]);
        if ($name === 'background') {
            $name = 'background-color';
        }
        $token = FragmentStyle::parse($name, $parts[2]);
        if (! $token) {
            $warnings[] = "$where · $name omitted (unsupported property or value)";

            continue;
        }
        if (str_contains(strtolower($parts[2]), 'rem')) {
            $warnings[] = "$where · $name rounded to pixels using 16 px per rem";
        }
        unset($paint[$name]);
        $paint[$name] = $token;
    }
    if (count($paint) > 32) {
        reject("$where · too many styles.");
    }

    return $paint;
}

// Compile simple compounds and child/descendant combinators. No user regex.
function selector(string $text): ?array
{
    $parts = preg_split('/(>| )/', preg_replace('/ *> */', '>', trim($text)), -1, PREG_SPLIT_DELIM_CAPTURE);
    if (count($parts) > 15) {
        return null;
    }
    $score = 0;
    foreach ($parts as $i => $part) {
        if ($i % 2) {
            continue;
        }
        if (! preg_match('/^([a-z][a-z0-9-]*|\*)?((?:[.#][a-z_-][a-z0-9_-]*){0,8})$/iD', $part, $m) || ! $part) {
            return null;
        }
        $score += substr_count($part, '#') * 10000 + substr_count($part, '.') * 100 + (int) ($m[1] !== '' && $m[1] !== '*');
        $parts[$i] = [strtolower($m[1]), array_flip(preg_split('/(?=[.#])/', $m[2], -1, PREG_SPLIT_NO_EMPTY))];
    }

    return [$score, $parts];
}

function matchesPath(array $parts, array $path): bool
{
    // Track every possible ancestor, including repeated descendant matches.
    $previous = [];
    for ($i = 0; $i < count($parts); $i += 2) {
        [$tag,$keys] = $parts[$i];
        $any = false;
        $current = [];
        foreach ($path as $j => [$type,$attrs]) {
            $parent = $previous[$j - 1] ?? false;
            $any = $any || $parent;
            $current[$j] = (! $i || ($parts[$i - 1] === '>' ? $parent : $any))
                && ($tag === '' || $tag === '*' || $type === $tag) && ! array_diff_key($keys, $attrs);
        }
        $previous = $current;
    }

    return end($previous);
}

function mediaRange(string $header): ?array
{
    $min = 0;
    $max = null;
    $terms = explode(' and ', strtolower(substr($header, 6)));
    if (trim($terms[0]) === 'screen') {
        array_shift($terms);
    }
    if (! $terms || count($terms) > 2) {
        return null;
    }
    foreach ($terms as $term) {
        if (! preg_match('/^\( *(min|max)-width *: *(\d{1,4})px *\)$/D', trim($term), $m)) {
            return null;
        }
        if ($m[1] === 'min') {
            $min = max($min, (int) $m[2]);
        } else {
            $max = min($max ?? 9999, (int) $m[2]);
        }
    }

    return $max !== null && $max < $min ? null : [$min, $max];
}

function compileSheet(string $css, string $file, array &$rules, array &$warnings, int &$remaining, ?array $range = null): void
{
    while ($css !== '') {
        if (count($warnings) > 256) {
            reject('Too many conversion notes. Simplify the stylesheets.');
        }
        $open = strpos($css, '{');
        if (! $open || $open > 512 || strpbrk(substr($css, 0, $open), '};') !== false) {
            reject("$file · malformed CSS rule.");
        }
        $head = trim(substr($css, 0, $open));
        $depth = 1;
        for ($end = $open + 1; $end < strlen($css); $end++) {
            if ($css[$end] === '{') {
                $depth++;
            }
            if ($css[$end] === '}' && --$depth === 0) {
                break;
            }
        }
        if ($depth) {
            reject("$file · unclosed rule.");
        }
        $body = substr($css, $open + 1, $end - $open - 1);
        $css = trim(substr($css, $end + 1));
        if ($head[0] === '@') {
            if (! $range && preg_match('/^@media[ (]/i', $head) && ($bounds = mediaRange($head))) {
                compileSheet(trim($body), $file, $rules, $warnings, $remaining, $bounds);
            } else {
                $warnings[] = "$file · unsupported at-rule or media condition omitted";
            }

            continue;
        }
        $paint = declarations($body, $file, $warnings);
        // Commas inside functional pseudo-classes cannot split a selector list.
        if (strpbrk($head, '()[]') !== false) {
            $warnings[] = "$file · unsupported selector list omitted";

            continue;
        }
        foreach (explode(',', $head) as $part) {
            if (--$remaining < 0) {
                reject('Use at most 256 selectors.');
            }
            if (! ($compiled = selector($part))) {
                $warnings[] = "$file · unsupported selector omitted";

                continue;
            }
            if ($paint) {
                $rules[] = [$compiled[0], $compiled[1], [...($range ?? [0, null]), $paint]];
            }
        }
    }
}

function cascade(array &$node, array $path, array $rules): void
{
    $path[] = [$node['tag'], $node['keys']];
    unset($node['keys']);
    foreach ($rules as [,$parts,$layer]) {
        if (matchesPath($parts, $path)) {
            $node['cascade'][] = $layer;
            if (count($node['cascade']) > 32) {
                reject('Too many matching rules. Simplify the stylesheets.');
            }
        }
    }
    foreach ($node['children'] as &$child) {
        cascade($child, $path, $rules);
    }
}

function applySheets(array &$root, array $files, array $links, array &$warnings): void
{
    $rules = [];
    $used = [];
    $remaining = 256;
    foreach ($links as $href) {
        $name = basename($href);
        if (isset($used[$name]) && $used[$name] !== $href) {
            reject("Ambiguous links for $name. Use distinct filenames.");
        }
        $used[$name] = $href;
        if (! isset($files[$name])) {
            reject("Missing $name. Choose all linked CSS files and paste again.");
        }
        // Comments don't introduce descendant combinators. Keep actual whitespace
        // and reject splits where concatenation could manufacture a new token.
        $css = '';
        foreach (preg_split('~/\*.*?\*/~s', $files[$name], -1, PREG_SPLIT_NO_EMPTY) as $part) {
            if ($css !== '' && preg_match('/[a-z0-9_#@.-][a-z0-9_(-]/i', $css[-1].$part[0])) {
                reject("$name · remove comments that split CSS tokens.");
            }
            $css .= $part;
        }
        if (substr_count($css, '{') > 512) {
            reject("$name · use at most 512 rule blocks.");
        }
        if (preg_match('/[^a-z0-9\s#.,%():;{}@>*+_!\[\]=\x2d]|@import|(?:url|image|var|attr|expression)\s*\(/i', $css)) {
            reject("$name · remove unsafe CSS, URLs, imports or unsupported characters.");
        }
        compileSheet(trim(preg_replace('/\s+/', ' ', $css)), $name, $rules, $warnings, $remaining);
    }
    if (array_diff_key($files, $used)) {
        reject('Remove unlinked files or include their stylesheet links.');
    }
    if ($links) {
        $warnings[] = 'Applied in link order · '.implode(' → ', array_map('basename', $links)).'. Classes and IDs are discarded after matching.';
    }
    // Stable sorting preserves sheet and source order for ties.
    usort($rules, static fn ($a, $b) => $a[0] <=> $b[0]);
    foreach ($root['children'] as &$child) {
        cascade($child, [], $rules);
    }
}
