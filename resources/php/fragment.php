<?php

declare(strict_types=1);
use Sunrice\VisualEditor\Layout\BrandAssets;
use Sunrice\VisualEditor\Layout\Editions;
use Sunrice\VisualEditor\Layout\FragmentStyle;
use Sunrice\VisualEditor\Layout\LinkTarget;

// Standalone CLI worker. No application bootstrap, cookies, files or URL resolution.
if (PHP_SAPI !== 'cli') {
    exit(1);
}

// What it says goes out in English with its values beside it: the panel says it in the reader's language.
/** @param array<string, string> $values */
function reject(string $reason, array $values = []): never
{
    echo json_encode(['error' => [$reason, $values]]);
    exit;
}

// Text is stored as text and escaped when printed. Refuse what only makes sense as a template
// all the same, but let people write a handle (@sunrice) or a comparison (< 10).
function template(string $text): bool
{
    return preg_match('~[{}]|\[\[|\$\(|<[a-z/!?]|\?>|@[a-z]+\s*\(|@(?:php|verbatim|if|isset|empty|unless|else\w*|for|foreach|forelse|while|switch|case|default|break|continue|include\w*|extends|section|yield|show|stop|parent|push\w*|prepend\w*|stack|component\w*|slot|props|aware|csrf|method|error|json|js|inject|livewire\w*|vite|auth|guest|can\w*|env|production|once|use|end\w+)\b~i', $text) !== 0;
}

require __DIR__.'/../../src/Layout/BrandAssets.php';
require __DIR__.'/../../src/Layout/Editions.php';
require __DIR__.'/../../src/Layout/FragmentStyle.php';
require __DIR__.'/../../src/Layout/LinkTarget.php';
require __DIR__.'/sheets.php';
$links = [];
$styled = false;
$input = stream_get_contents(STDIN, 100001);
$aliases = [];
$paths = [];
$files = unpackSheets($input, $aliases);
if (! $input || strlen($input) > 100000 || ! preg_match('//u', $input) || str_contains($input, "\0")) {
    reject('Paste up to 100 KB of UTF-8 HTML.');
}
if (str_contains($input, '<!') || str_contains($input, '<?')) {
    reject('Take out comments, the doctype and template code: only the HTML of the page itself can be imported.');
}
// HTML void elements in this dialect. XMLReader rejects literal < in attributes.
$input = preg_replace('~<(img|link)\b([^<>]*?)(?<!/)>~', '<$1$2/>', $input);
libxml_use_internal_errors(true);
libxml_set_external_entity_loader(static fn () => null);
$reader = XMLReader::XML('<root>'.$input.'</root>', 'UTF-8', LIBXML_NONET);
$count = 0;
$stack = [];
$warnings = [];
$blocked = [];
$root = null;
while ($reader->read()) {
    $depth = $reader->depth;
    if ($reader->nodeType !== XMLReader::END_ELEMENT && $depth && (++$count > 1000 || $depth > 20)) {
        reject('Keep the page within 1,000 elements and texts together, nested up to 20 levels deep.');
    }
    if ($reader->nodeType === XMLReader::ELEMENT) {
        $tag = $reader->name;
        if ($depth && ! preg_match('/^(figure|figcaption|section|main|div|header|footer|aside|nav|article|h[1-6]|p|ul|ol|li|a|img|link)$/D', $tag)) {
            $reason = match (strtolower($tag)) {
                'script', 'template' => 'script',
                'style', 'link' => 'stylesheet',
                'svg', 'iframe', 'embed', 'object' => 'embed',
                'form', 'input', 'textarea', 'select', 'button' => 'form',
                default => 'element',
            };
            $blocked[] = [$count, $reason];
            $tag = 'blocked';
        }
        $attrs = [];
        $keys = [];
        $inline = null;
        if (in_array($tag, ['figure', 'figcaption', 'footer', 'aside', 'nav'], true)) {
            $styled = true;
        }
        $empty = $reader->isEmptyElement;
        $attributes = $reader->attributeCount;
        if ($attributes > ($tag === 'img' ? 7 : ($tag === 'a' || $reader->getAttribute('data-flow') !== null ? 4 : 3))) {
            reject('A part of this HTML has too many attributes. Take out those it doesn’t need.');
        }
        while ($reader->moveToNextAttribute()) {
            $key = $reader->name;
            if ($tag === 'a' && $key === 'href') {
                // An address has its own closed grammar: an email link carries an @.
                if ($reader->value !== '' && ! LinkTarget::valid($reader->value) && ! LinkTarget::anchor($reader->value)) {
                    $blocked[] = [$count, 'link'];
                }
            } elseif ($tag === 'img' && in_array($key, ['src', 'data-phone', 'data-tablet'], true) && preg_match('~^@media/[1-9][0-9]{0,14}$~D', $reader->value)) {
                // A photo of the media library, by its record. The application looks it up.
                $attrs[$key] = $reader->value;
            } elseif ($tag === 'img' && $key === 'alt' ? template($reader->value) : preg_match('/[{}@<>]|\[\[|\$\(/', $reader->value)) {
                $blocked[] = [$count, 'code'];
            }
            if ($key === 'data-quiet' && $tag === 'a' && $reader->value === 'true') {
                $attrs['quiet'] = true;
                $styled = true;
            } elseif ($key === 'data-emblem' && in_array($tag, ['a', 'div'], true) && BrandAssets::emblem($reader->value) !== null) {
                $attrs['emblem'] = $reader->value;
                $styled = true;
            } elseif ($key === 'data-skip' && $tag === 'a' && $reader->value === 'true') {
                $attrs['skip'] = true;
                $styled = true;
            } elseif ($key === 'data-edition' && $tag === 'div' && in_array($reader->value, array_map(strval(...), Editions::KNOWN), true)) {
                $attrs['edition'] = $reader->value;
                $styled = true;
            } elseif ($key === 'data-fonts' && $tag === 'div' && BrandAssets::validFonts($reader->value)) {
                $attrs['fonts'] = $reader->value;
                $styled = true;
            } elseif ($key === 'data-flow' && (FragmentStyle::FLOWS[$reader->value] ?? null) === $tag) {
                $attrs['flow'] = $reader->value;
                $styled = true;
            } elseif ($key === 'data-anchor' && preg_match('/^sv-target-[1-9][0-9]{0,2}$/D', $reader->value)) {
                $attrs['anchor'] = $reader->value;
                $styled = true;
            } elseif ($tag === 'header' && $key === 'data-masthead' && in_array($reader->value, ['glass', 'inset'], true)) {
                $attrs['masthead'] = $reader->value;
                $styled = true;
            } elseif (in_array($key, ['data-shape', 'data-menu'], true) && $tag === 'div' && $reader->value === 'true') {
                $attrs[substr($key, 5)] = true;
                $styled = true;
            } elseif ($key === 'data-fold' && $tag === 'div' && in_array($reader->value, ['shut', 'open'], true)) {
                $attrs['fold'] = $reader->value;
                $styled = true;
            } elseif ($tag === 'section' && $key === 'data-cover' && in_array($reader->value, ['center', 'bottom'], true)) {
                $attrs['cover'] = $reader->value;
                $styled = true;
            } elseif ($key === 'style') {
                $styled = true;
                $inline = [$reader->value, "#$count"];
            } elseif ($tag === 'link' && in_array($key, ['href', 'rel'], true)) {
                $attrs[$key] = $reader->value;
            } elseif ($key === 'class' || $key === 'id') {
                if (! $files) {
                    $warnings[] = [':part: its :attribute was left out', ['part' => "#$count · $tag", 'attribute' => $key]];
                }
                if ($key === 'id') {
                    $keys['#'.$reader->value] = true;
                } else {
                    foreach (preg_split('/\s+/', $reader->value) as $class) {
                        $keys['.'.$class] = true;
                    }
                }
            } elseif (($tag === 'img' && in_array($key, ['src', 'alt', 'data-phone', 'data-tablet'], true)) || ($tag === 'a' && $key === 'href')) {
                if (in_array($key, ['data-phone', 'data-tablet'], true)) {
                    $styled = true;
                }
                $attrs[$key] = $reader->value;
            } else {
                $blocked[] = [$count, "$tag $key"];
            }
        }
        // Paths are opaque identifiers. Never open a file or resolve a URL.
        if ($tag === 'img' && isset($attrs['src']) && str_contains($attrs['src'], '.')) {
            $path = $attrs['src'];
            if (strlen($path) > 200 || ! preg_match('~^(?:\./|/)?(?:[a-z0-9_-][a-z0-9_.-]*/)*[a-z0-9_-][a-z0-9_.-]*\.(?:jpe?g|png|webp|avif|gif)$~iD', $path)) {
                reject('Name every image by its file, like images/photo.jpg. Addresses of other sites can’t be used.');
            }
            $paths[$path] = true;
            if (count($paths) > 24) {
                reject('This page uses more than 24 different images. Import it in parts.');
            }
            $attrs['src'] = $aliases[$path] ?? '';
        }
        if ($tag === 'link') {
            $href = $attrs['href'] ?? '';
            if ($depth !== 1 || ! $empty || $attributes !== 2 || strtolower($attrs['rel'] ?? '') !== 'stylesheet' || ! preg_match('~^(?:\./|/)?(?:[a-z0-9_-][a-z0-9_.-]*/)*[a-z0-9_-][a-z0-9_.-]*\.css$~iD', $href) || count($links) >= 8) {
                reject('Put links to stylesheets above the page, at most 8, and only to CSS files you chose.');
            }
            $links[] = $href;
            $styled = true;

            continue;
        }
        $stack[] = ['keys' => $keys, 'paint' => [], 'inline' => $inline, 'tag' => $tag, 'attrs' => $attrs, 'text' => '', 'children' => []];
        if (! $empty) {
            continue;
        }
    } elseif (in_array($reader->nodeType, [XMLReader::TEXT, XMLReader::WHITESPACE, XMLReader::SIGNIFICANT_WHITESPACE], true)) {
        $stack[$depth - 1]['text'] .= $reader->value;

        continue;
    } elseif ($reader->nodeType !== XMLReader::END_ELEMENT) {
        reject('Only text and HTML can be imported. Take out everything else.');
    }
    $node = array_pop($stack);
    $node['text'] = trim(preg_replace('/\s+/u', ' ', $node['text']));
    // Allow literal email words in text, never directives or attribute values.
    $literal = str_contains($node['text'], '@')
        ? preg_replace('/(?<!\S)[a-z0-9_.+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}(?!\S)/i', '', $node['text'])
        : $node['text'];
    if ($literal === null || template($literal)) {
        $blocked[] = [null, 'code'];
    }
    if (! $depth) {
        $root = $node;
    } else {
        $stack[$depth - 1]['children'][] = $node;
    }
}
if (! $root || libxml_get_errors()) {
    reject('This HTML can’t be read. Check that every tag is closed, every attribute has quotes, and & is written as &amp;.');
}
if ($blocked) {
    reject('These parts can’t be imported. Take them out first: :parts', ['parts' => $blocked]);
}
// Parts are placed over each other only in pages whose sections hold what lies in them.
define('PLACED', ($root['children'][0]['attrs']['edition'] ?? null) === '3');
applySheets($root, $files, $links, $warnings);
if (array_diff_key($aliases, $paths)) {
    reject('An image was chosen that this HTML doesn’t use. Paste it again.');
}
if (array_diff_key($paths, $aliases)) {
    echo json_encode(['paths' => array_keys($paths)], JSON_THROW_ON_ERROR);
    exit;
}
echo json_encode(compact('styled', 'root', 'warnings', 'count') + ['linked' => (bool) $links], JSON_THROW_ON_ERROR);
