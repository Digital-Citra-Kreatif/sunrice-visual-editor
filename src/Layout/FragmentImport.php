<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\Process\Process;
use Throwable;

final class FragmentImport
{
    private int $index = 0;

    /** @var list<string> */
    private array $warnings = [];

    public static function enabled(Request $request): bool
    {
        return SectionLibrary::enabled() && app()->environment('local')
            && in_array($request->getHost(), ['127.0.0.1', 'localhost', '[::1]'], true)
            && in_array($request->ip(), ['127.0.0.1', '::1'], true)
            && config('filesystems.disks.public.driver') === 'local'
            && config('sunrice-visual-editor.layout.import') === true;
    }

    /**
     * @param  array<string,array<string,mixed>>  $images
     * @return array{tree:list<array<string,mixed>>,warnings:list<string>,count:int}|array{paths:list<string>}
     */
    public function convert(string $html, array $images, bool $discover = false): array
    {
        abort_if(strlen($html) > 100000, 413);
        try {
            $worker = new Process(['/usr/bin/env', '-i', '/usr/bin/prlimit', '--as=134217728', '--cpu=1', '--', '/usr/bin/php8.4', '-n',
                '-d', 'extension=dom', '-d', 'extension=xmlreader', '-d', 'memory_limit=16M', __DIR__.'/../../resources/php/fragment.php'],
                input: $html, timeout: 2);
            $worker->mustRun();
            $result = json_decode($worker->getOutput(), true, flags: JSON_THROW_ON_ERROR);
        } catch (Throwable) {
            abort(503, 'The bounded parser is unavailable or reached its time or memory limit.');
        }
        if (isset($result['error'])) {
            $this->invalid($result['error']);
        }
        if (isset($result['paths'])) {
            if (! $discover || ! $images) {
                $this->invalid('Map each local image to an available published image field.');
            }

            return ['paths' => $result['paths']];
        }
        $this->index = 0;
        $this->warnings = $result['warnings'];
        if ($result['styled']) {
            $this->container($result['root']);
            $this->warnings[] = 'Supported styles only. Fluid widths use the preview width. Images are capped at container width and equal columns may shrink. Viewport heights, fonts and default margins can vary. Links are inactive on the canvas.';
            foreach ($result['root']['children'] as $child) {
                if ($child['tag'] === 'li') {
                    $this->invalid('Place list items inside a list.');
                }
            }
            $tree = array_map(fn ($item) => $this->element($item, $images), $result['root']['children']);
        } else {
            $tree = $this->sections($result['root'], $images);
        }
        if (! $tree) {
            $this->invalid('Add at least one section.');
        }

        return ['tree' => $tree, 'warnings' => $this->warnings, 'count' => $result['count']];
    }

    /**
     * @param  array<string,mixed>  $item
     * @param  array<string,array<string,mixed>>  $images
     * @return array<string,mixed>
     */
    private function element(array $item, array $images): array
    {
        $tag = $item['tag'];
        if ($tag === 'li' && $item['text'] === '' && ! $item['children']) {
            $this->invalid('Empty list item.');
        }
        $base = ['element' => $tag, 'paint' => $item['paint']] + array_intersect_key($item, ['cascade' => true]);
        if (isset($item['attrs']['anchor'])) {
            $base['anchor'] = $item['attrs']['anchor'];
        }
        if (isset($item['attrs']['edition'])) {
            $base['edition'] = (int) $item['attrs']['edition'];
        }
        foreach (['emblem', 'fonts', 'skip', 'menu', 'fold', 'shape', 'quiet'] as $property) {
            if (isset($item['attrs'][$property])) {
                $base[$property] = $item['attrs'][$property];
            }
        }
        if (isset($item['attrs']['flow'])) {
            $base['flow'] = $item['attrs']['flow'];
        }
        if (isset($item['attrs']['masthead'])) {
            $base['masthead'] = $item['attrs']['masthead'];
        }
        if (isset($item['attrs']['cover'])) {
            $base['cover'] = $item['attrs']['cover'];
        }
        if (in_array($tag, ['img', 'a'], true)) {
            return $base + $this->sections(['text' => '', 'children' => [$item]], $images)[0];
        }
        if ($this->heading($item)) {
            return $base + $this->node('fragment', $this->text($item));
        }
        if (in_array($tag, ['p', 'figcaption'], true) || ($tag === 'li' && ! $item['children'])) {
            return $base + $this->node('fragment', '', $this->text($item));
        }
        if (isset($item['attrs']['shape']) || isset($item['attrs']['menu'])) {
            if ($item['text'] !== '' || $item['children']) {
                $this->invalid('A shape or menu button has nothing in it.');
            }

            return $base + ['children' => []] + $this->node('fragment');
        }
        $this->container($item);
        $children = [];
        foreach ($item['children'] as $child) {
            if (in_array($tag, ['ul', 'ol'], true) !== ($child['tag'] === 'li')) {
                $this->invalid('Lists must contain list items only.');
            }
            $children[] = $this->element($child, $images);
        }

        return $base + compact('children') + $this->node('fragment');
    }

    /**
     * @param  array<string,mixed>  $parent
     * @param  array<string,array<string,mixed>>  $images
     * @return list<array<string,mixed>>
     */
    private function sections(array $parent, array $images): array
    {
        $this->container($parent);
        $out = [];
        $nodes = $parent['children'];
        for ($i = 0; $i < count($nodes); $i++) {
            $item = $nodes[$i];
            $tag = $item['tag'];
            $attrs = $item['attrs'];
            if (in_array($tag, ['section', 'main', 'header', 'div'], true)) {
                $this->warnings[] = "$tag wrapper flattened";
                array_push($out, ...$this->sections($item, $images));
            } elseif ($tag === 'img') {
                $field = $attrs['src'] ?? '';
                if (! isset($images[$field]) || $item['text'] !== '' || $item['children']) {
                    $this->invalid('Use an available image field name as src. URLs and files cannot be imported.');
                }
                $extra = [];
                foreach (['phone', 'tablet'] as $device) {
                    $source = $attrs['data-'.$device] ?? null;
                    if ($source !== null) {
                        if (! isset($images[$source])) {
                            $this->invalid('Use published image fields for responsive images.');
                        }
                        $extra['sources'][$device] = ['field' => $source, 'id' => $images[$source]['id']];
                    }
                }
                $out[] = $extra + $this->node('image') + ['field' => $field, 'media' => $images[$field]['id'], 'alt' => $attrs['alt'] ?? $images[$field]['alt']];
            } elseif ($tag === 'a') {
                $out[] = $this->node('cta') + ['label' => $this->text($item), 'href' => $attrs['href'] ?? ''];
            } elseif ($tag === 'article' || $tag === 'ol' || $tag === 'ul') {
                if ($tag === 'article') {
                    $items = [$item];
                    while (($nodes[$i + 1]['tag'] ?? null) === 'article') {
                        $items[] = $nodes[++$i];
                    }
                } else {
                    $this->container($item);
                    $items = $item['children'];
                    $this->warnings[] = "$tag converted to cards without list markers";
                }
                $cards = [];
                foreach ($items as $card) {
                    if ($tag !== 'article' && $card['tag'] !== 'li') {
                        $this->invalid('Lists must contain only list items.');
                    }
                    if (! $card['children']) {
                        $cards[] = $this->node('card', $this->text($card));

                        continue;
                    }
                    $this->container($card);
                    $parts = $card['children'];
                    if (! $this->heading($parts[0]) || count($parts) > 2 || (isset($parts[1]) && $parts[1]['tag'] !== 'p')) {
                        $this->invalid('Use a heading and optional paragraph in each card.');
                    }
                    $cards[] = $this->node('card', $this->text($parts[0]), isset($parts[1]) ? $this->text($parts[1]) : '');
                }
                $grid = $this->node('card-group');
                $grid['children'] = $cards;
                $out[] = $grid;
            } elseif ($this->heading($item)) {
                $caption = ($nodes[$i + 1]['tag'] ?? null) === 'p' ? $this->text($nodes[++$i]) : '';
                if ($tag !== 'h1') {
                    $this->warnings[] = "$tag converted to an article heading";
                }
                $out[] = $this->node($tag === 'h1' ? 'hero' : 'article-header', $this->text($item), $caption);
            } elseif ($tag === 'p') {
                $this->warnings[] = 'Standalone paragraph mapped to an article caption';
                $out[] = $this->node('article-header', '', $this->text($item));
            } else {
                $this->invalid('Place list items inside a list.');
            }
        }

        return $out;
    }

    /** @param array<string,mixed> $node */
    private function heading(array $node): bool
    {
        return in_array($node['tag'], ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'], true);
    }

    /** @param array<string,mixed> $node */
    private function container(array $node): void
    {
        if ($node['text'] !== '' || ! $node['children']) {
            $this->invalid('Wrap text in headings or paragraphs and remove empty containers.');
        }
    }

    /** @param array<string,mixed> $node */
    private function text(array $node): string
    {
        if ($node['children'] || $node['text'] === '') {
            $this->invalid('Use non-empty plain text. Place links on their own line outside paragraphs.');
        }

        return $node['text'];
    }

    /** @return array<string,mixed> */
    private function node(string $type, string $title = '', string $caption = ''): array
    {
        // Stable placeholders for comparison. Confirmation assigns independent identities.
        $id = sprintf('00000000-0000-4000-8000-%012d', ++$this->index);
        $pin = in_array($type, ['card', 'image', 'fragment'], true) ? [] : ['version' => 2];

        return compact('id', 'type', 'title', 'caption') + ['spacing' => 'roomy', 'children' => []] + $pin;
    }

    private function invalid(string $reason): never
    {
        throw ValidationException::withMessages(['fragment' => $reason]);
    }
}
