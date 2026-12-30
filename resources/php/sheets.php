<?php

declare(strict_types=1);

use Sunrice\VisualEditor\Layout\FragmentStyle;

// Loaded only by the isolated fragment worker. Filenames are opaque lookup keys.
function unpackSheets(string &$input, array &$aliases): array
{
    if (! str_starts_with($input, '{')) {
        return [];
    }
    $bundle = json_decode($input, true, 5);
    if (! is_string($bundle['html'] ?? null) || ! is_array($bundle['files'] ?? null) || ! array_is_list($bundle['files']) || count($bundle['files']) > 8) {
        reject('Choose up to 8 CSS files.');
    }
    $aliases = $bundle['images'] ?? [];
    if (! is_array($aliases) || count($aliases) > 24) {
        reject('This page uses more than 24 different images. Import it in parts.');
    }
    foreach ($aliases as $field) {
        if (! is_string($field) || ! preg_match('/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/D', $field)) {
            reject('Choose a published image of the page for every image.');
        }
    }
    $input = $bundle['html'];
    $files = [];
    foreach ($bundle['files'] as $file) {
        $name = $file['name'] ?? null;
        if (! is_string($name) || ! preg_match('/^[a-z0-9_-][a-z0-9_.-]{0,95}\.css$/iD', $name) || ! is_string($file['css'] ?? null)) {
            reject('Give the CSS files names with only letters, digits, dots, hyphens and underscores.');
        }
        if (isset($files[$name])) {
            reject('Two files are called :file. Rename one of them, and its link too.', ['file' => $name]);
        }
        $files[$name] = $file['css'];
    }

    return $files;
}

// Resolve only literal root constants. Never persist names, references or CSS text.
function rootConstants(string $body, array &$constants): void
{
    if (strlen($body) > 2048 || substr_count($body, ';') > 32) {
        reject('The :root part of the stylesheet is too long. Take out what this page doesn’t use.');
    }
    foreach (explode(';', $body) as $line) {
        if (trim($line) === '') {
            continue;
        }
        if (! preg_match('/^(--[a-zA-Z][a-zA-Z0-9_-]{0,29}) *: *([a-zA-Z0-9#.% -]{1,64})$/D', trim($line), $m)
            || preg_match('/^(initial|inherit|unset|revert|revert-layer)$/iD', $m[2])) {
            reject('A value in the :root part of the stylesheet can’t be read. Write a plain colour, size or word there.');
        }
        $constants[$m[1]] = $m[2];
        if (count($constants) > 32) {
            reject('The :root part of the stylesheet has more than 32 values. Take out what this page doesn’t use.');
        }
    }
}

function resolveConstants(string $value, array $constants): string
{
    if (! preg_match('/var\s*\(/i', $value)) {
        return $value;
    }
    $resolved = preg_replace_callback('/(?<![a-zA-Z0-9_-])[vV][aA][rR]\( *(--[a-zA-Z][a-zA-Z0-9_-]{0,29}) *(?:, *([a-zA-Z0-9#.% -]{1,64}))?\)(?![a-zA-Z0-9_%.-])/', static function ($m) use ($constants) {
        return $constants[$m[1]] ?? (isset($m[2]) ? trim($m[2]) : reject('The stylesheet uses a var() that has no value. Give it one in :root.'));
    }, $value, 4);
    if (strlen($resolved) > 160 || preg_match('/var\s*\(/i', $resolved)) {
        reject('A value in the stylesheet uses more than four var(). Write it out.');
    }

    return $resolved;
}

function declarations(string $text, string $where, array &$warnings, array $constants): array
{
    if (strlen($text) > 2048 || substr_count($text, ';') > 32) {
        reject(':part: this has too many styles. Take some out.', ['part' => $where]);
    }
    $paint = [];
    foreach (explode(';', $text) as $line) {
        if (trim($line) === '') {
            continue;
        }
        if (! preg_match('/^([a-z-]{1,32})\s*:\s*([a-z0-9_#.,%() -]{1,480})$/iD', trim($line), $parts) || preg_match('/(?:url|image|attr|expression)\s*\(/i', $line)) {
            reject(':part: this CSS can’t be read. Check it for typing mistakes, and take out url() and calculations.', ['part' => $where]);
        }
        $name = strtolower($parts[1]);
        if (str_starts_with($name, '--')) {
            reject('Values that start with -- can only stand in :root, at the top of the stylesheet.');
        }
        $value = resolveConstants($parts[2], $constants);
        $background = $name === 'background';
        if ($background) {
            $name = str_starts_with(strtolower($value), 'linear-gradient(') ? 'background-image' : 'background-color';
        }
        $token = FragmentStyle::parse($name, $value);
        if (! $token || (! PLACED && FragmentStyle::placed($name, $token))) {
            $warnings[] = [':part: :property can’t be used here and was left out', ['part' => $where, 'property' => $name]];

            continue;
        }
        if (str_contains(strtolower($value), 'rem')) {
            $warnings[] = [':part: :property was changed to whole pixels', ['part' => $where, 'property' => $name]];
        }
        if ($background) {
            // The supported background shorthand also clears the other component.
            if ($name === 'background-image') {
                $paint['background-color'] = ['hex', '00000000'];
            } else {
                $paint['background-image'] = ['choice', 'none'];
            }
        }
        unset($paint[$name]);
        $paint[$name] = $token;
    }
    if (count($paint) > 32) {
        reject(':part: this has too many styles. Take some out.', ['part' => $where]);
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

function compileSheet(string $css, string $file, array &$rules, array &$warnings, int &$remaining, array &$constants, ?array $range = null): void
{
    while ($css !== '') {
        if (count($warnings) > 256) {
            reject('Too much of these stylesheets can’t be used. Take out what this page doesn’t use.');
        }
        $open = strpos($css, '{');
        if (! $open || $open > 512 || strpbrk(substr($css, 0, $open), '};') !== false) {
            reject(':part: this CSS can’t be read. Check that every rule has its { and }.', ['part' => $file]);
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
            reject(':part: this CSS can’t be read. Check that every rule has its { and }.', ['part' => $file]);
        }
        $body = substr($css, $open + 1, $end - $open - 1);
        $css = trim(substr($css, $end + 1));
        if ($head[0] === '@') {
            if (! $range && preg_match('/^@media[ (]/i', $head) && ($bounds = mediaRange($head))) {
                compileSheet(trim($body), $file, $rules, $warnings, $remaining, $constants, $bounds);
            } else {
                $warnings[] = [':part: a rule with @ can’t be used here and was left out', ['part' => $file]];
            }

            continue;
        }
        if ($head === ':root' && ! $range) {
            rootConstants($body, $constants);

            continue;
        }
        $selectors = [];
        // Commas inside functional pseudo-classes cannot split a selector list.
        if (strpbrk($head, '()[]') !== false) {
            $warnings[] = [':part: a rule can’t be used here and was left out', ['part' => $file]];

            continue;
        }
        foreach (explode(',', $head) as $part) {
            if (--$remaining < 0) {
                reject('The stylesheets have too many rules. Take out what this page doesn’t use.');
            }
            if (! ($compiled = selector($part))) {
                $warnings[] = [':part: a rule can’t be used here and was left out', ['part' => $file]];

                continue;
            }
            $selectors[] = $compiled;
        }
        $rules[] = [$selectors, $range ?? [0, null], $body, $file];
    }
}

function cascade(array &$node, array $path, array $rules, array &$warnings, array $constants): void
{
    $path[] = [$node['tag'], $node['keys']];
    if (isset($node['inline'])) {
        [$text,$where] = $node['inline'];
        $node['paint'] = declarations($text, $where, $warnings, $constants);
    }
    unset($node['keys'], $node['inline']);
    foreach ($rules as [,$parts,$layer]) {
        if (matchesPath($parts, $path)) {
            $node['cascade'][] = $layer;
            if (count($node['cascade']) > 32) {
                reject('The stylesheets have too many rules. Take out what this page doesn’t use.');
            }
        }
    }
    foreach ($node['children'] as &$child) {
        cascade($child, $path, $rules, $warnings, $constants);
    }
}

function applySheets(array &$root, array $files, array $links, array &$warnings): void
{
    $blocks = $constants = $rules = [];
    $used = [];
    $remaining = 1024;
    foreach ($links as $href) {
        $name = basename($href);
        if (isset($used[$name]) && $used[$name] !== $href) {
            reject('Two files are called :file. Rename one of them, and its link too.', ['file' => $name]);
        }
        $used[$name] = $href;
        if (! isset($files[$name])) {
            reject('The page links to :file, but it wasn’t chosen. Choose all its CSS files and paste again.', ['file' => $name]);
        }
        // Comments don't introduce descendant combinators. Keep actual whitespace
        // and reject splits where concatenation could manufacture a new token.
        $css = '';
        foreach (preg_split('~/\*.*?\*/~s', $files[$name], -1, PREG_SPLIT_NO_EMPTY) as $part) {
            if ($css !== '' && preg_match('/[a-z0-9_#@.-][a-z0-9_(-]/i', $css[-1].$part[0])) {
                reject(':part: a comment stands in the middle of a word or value. Take it out.', ['part' => $name]);
            }
            $css .= $part;
        }
        if (substr_count($css, '{') > 2048) {
            reject('The stylesheets have too many rules. Take out what this page doesn’t use.');
        }
        if (preg_match('/[^a-z0-9\s#.,%():;{}@>*+_!\[\]=\x2d]|@import|(?:url|image|attr|expression)\s*\(/i', $css)) {
            reject(':part: take out url(), @import and signs that don’t belong in CSS.', ['part' => $name]);
        }
        compileSheet(trim(preg_replace('/\s+/', ' ', $css)), $name, $blocks, $warnings, $remaining, $constants);
    }
    foreach ($blocks as [$selectors, $range, $body, $file]) {
        $paint = declarations($body, $file, $warnings, $constants);
        if ($paint) {
            foreach ($selectors as [$score, $parts]) {
                $rules[] = [$score, $parts, [...$range, $paint]];
            }
        }
        if (count($warnings) > 256) {
            reject('Too much of these stylesheets can’t be used. Take out what this page doesn’t use.');
        }
    }
    if (array_diff_key($files, $used)) {
        reject('A CSS file was chosen that the page doesn’t link to. Leave it out, or add its link.');
    }
    if ($links) {
        $warnings[] = ['The stylesheets were used in this order: :files', ['files' => implode(' → ', array_map('basename', $links))]];
    }
    // Stable sorting preserves sheet and source order for ties.
    usort($rules, static fn ($a, $b) => $a[0] <=> $b[0]);
    foreach ($root['children'] as &$child) {
        cascade($child, [], $rules, $warnings, $constants);
    }
}
