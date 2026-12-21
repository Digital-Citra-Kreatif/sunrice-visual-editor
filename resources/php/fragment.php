<?php

declare(strict_types=1);

use Sunrice\VisualEditor\Layout\FragmentStyle;

// Standalone CLI worker. No application bootstrap, cookies, files or URL resolution.
if (PHP_SAPI !== 'cli') {
    exit(1);
}

function reject(string $reason): never
{
    echo json_encode(['error' => $reason]);
    exit;
}

require __DIR__.'/../../src/Layout/FragmentStyle.php';
$styled = false;
$input = stream_get_contents(STDIN, 100001);
if (! $input || strlen($input) > 100000 || ! preg_match('//u', $input) || str_contains($input, "\0")) {
    reject('Paste up to 100 KB of UTF-8 HTML.');
}
if (str_contains($input, '<!') || str_contains($input, '<?')) {
    reject('Declarations, comments and templates are unsupported.');
}
// The only HTML void element in this dialect. XMLReader rejects literal < in attributes.
$input = preg_replace('~<img\b([^<>]*?)(?<!/)>~', '<img$1/>', $input);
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
    if ($reader->nodeType !== XMLReader::END_ELEMENT && $depth && (++$count > 500 || $depth > 20)) {
        reject('Keep the fragment within 500 nodes and 20 levels, including text.');
    }
    if ($reader->nodeType === XMLReader::ELEMENT) {
        $tag = $reader->name;
        if ($depth && ! preg_match('/^(figure|figcaption|section|main|div|header|article|h[1-6]|p|ul|ol|li|a|img)$/D', $tag)) {
            $reason = match (strtolower($tag)) {
                'script', 'template' => 'scripts or templates',
                'style', 'link' => 'stylesheets',
                'svg', 'iframe', 'embed', 'object' => 'graphics or embeds',
                'form', 'input', 'textarea', 'select', 'button' => 'forms or controls',
                default => 'unsupported element',
            };
            $blocked[] = "Node $count · $reason";
            $tag = 'blocked';
        }
        $attrs = [];
        $paint = [];
        if (in_array($tag, ['figure', 'figcaption'], true)) {
            $styled = true;
        }
        $empty = $reader->isEmptyElement;
        if ($reader->attributeCount > 3) {
            reject('Too many attributes. Remove styles and extra markup.');
        }
        while ($reader->moveToNextAttribute()) {
            $key = $reader->name;
            if (preg_match('/[{}@<>]|\[\[|\$\(/', $reader->value)) {
                $blocked[] = "Node $count · template syntax or encoded markup";
            }
            if ($key === 'style') {
                $styled = true;
                if (strlen($reader->value) > 2048 || substr_count($reader->value, ';') > 32) {
                    reject("Node $count · shorten inline styles.");
                }
                foreach (explode(';', $reader->value) as $declaration) {
                    if (trim($declaration) === '') {
                        continue;
                    }
                    if (! preg_match('/^([a-z-]{1,32})\s*:\s*([a-z0-9#.,%() -]{1,160})$/iD', trim($declaration), $parts) || preg_match('/(?:url|image|var|attr|expression)\s*\(/i', $declaration)) {
                        reject("Node $count · remove unsafe or malformed inline CSS.");
                    }
                    $name = strtolower($parts[1]);
                    if ($name === 'background') {
                        $name = 'background-color';
                    }
                    $token = FragmentStyle::parse($name, $parts[2]);
                    if (! $token) {
                        $warnings[] = "Node $count · $name omitted (unsupported property or value)";

                        continue;
                    }
                    if (str_contains(strtolower($parts[2]), 'rem')) {
                        $warnings[] = "Node $count · $name rounded to pixels using 16 px per rem";
                    }
                    unset($paint[$name]);
                    $paint[$name] = $token;
                }
                if (count($paint) > 32) {
                    reject("Node $count · too many styles.");
                }
            } elseif ($key === 'class' || $key === 'id') {
                $warnings[] = "Node $count · $tag $key removed";
            } elseif (($tag === 'img' && in_array($key, ['src', 'alt'], true)) || ($tag === 'a' && $key === 'href')) {
                $attrs[$key] = $reader->value;
            } else {
                $reason = match (true) {
                    strtolower($key) === 'style' => 'inline CSS',
                    str_starts_with(strtolower($key), 'on') => 'event handler',
                    default => 'unsupported attribute',
                };
                $blocked[] = "Node $count · $reason";
            }
        }
        $stack[] = ['paint' => $paint, 'tag' => $tag, 'attrs' => $attrs, 'text' => '', 'children' => []];
        if (! $empty) {
            continue;
        }
    } elseif (in_array($reader->nodeType, [XMLReader::TEXT, XMLReader::WHITESPACE, XMLReader::SIGNIFICANT_WHITESPACE], true)) {
        $stack[$depth - 1]['text'] .= $reader->value;

        continue;
    } elseif ($reader->nodeType !== XMLReader::END_ELEMENT) {
        reject('Only static text and elements are accepted.');
    }
    $node = array_pop($stack);
    $node['text'] = trim(preg_replace('/\s+/u', ' ', $node['text']));
    if (preg_match('/[{}@<>]|\[\[|\$\(/', $node['text'])) {
        $blocked[] = 'Template syntax or encoded markup';
    }
    if (! $depth) {
        $root = $node;
    } else {
        $stack[$depth - 1]['children'][] = $node;
    }
}
if (! $root || libxml_get_errors()) {
    reject('Check closing tags, quoted attributes and escaped ampersands.');
}
if ($blocked) {
    reject('Remove blocked content. '.implode(' • ', $blocked));
}
echo json_encode(compact('styled', 'root', 'warnings', 'count'), JSON_THROW_ON_ERROR);
