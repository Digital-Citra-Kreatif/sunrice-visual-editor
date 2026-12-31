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

    /** @param  array{int|null,string}  $part  what the worker found, counted from the top of the page */
    private static function blocked(array $part): string
    {
        $what = match ($part[1]) {
            'script' => __('a script'),
            'stylesheet' => __('a stylesheet'),
            'embed' => __('a drawing or embed'),
            'form' => __('a form, field or button'),
            'element' => __('an HTML tag that can’t be used here'),
            'link' => __('a link with an address that can’t be used'),
            'code' => __('template code'),
            // The tag and the attribute, as they stand in the HTML.
            default => $part[1],
        };

        return $part[0] === null ? $what : '#'.$part[0].' · '.$what;
    }

    /**
     * @param  array<string,array<string,mixed>>  $images
     * @return array{tree:list<array<string,mixed>>,warnings:list<string>,count:int,general:list<string>}|array{paths:list<string>}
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
            abort(503, __('This HTML took too long to read. Try again, or import it in parts.'));
        }
        if (isset($result['error'])) {
            [$text, $values] = $result['error'];
            if (is_array($values['parts'] ?? null)) {
                $values['parts'] = implode(' • ', array_map(self::blocked(...), $values['parts']));
            }
            $this->invalid(__($text, $values));
        }
        if (isset($result['paths'])) {
            if (! $discover || ! $images) {
                $this->invalid(__('Choose a published image of the page for every image.'));
            }

            return ['paths' => $result['paths']];
        }
        $this->index = 0;
        // The worker has no translations: its texts are looked up here.
        $this->warnings = array_map(static fn (array $note): string => __($note[0], $note[1]), $result['warnings']);
        // The order of the stylesheets comes last.
        $general = array_slice($this->warnings, $result['linked'] ? -1 : count($this->warnings));
        if ($result['styled']) {
            $this->container($result['root']);
            $this->warnings[] = $general[] = __('Sizes, fonts and spacing can differ a little from the original. Images are never wider than their place. Links don’t work on the canvas.');
            foreach ($result['root']['children'] as $child) {
                if ($child['tag'] === 'li') {
                    $this->invalid(__('A list item stands outside a list. Put it in a <ul> or <ol>.'));
                }
            }
            $tree = array_map(fn ($item) => $this->element($item, $images), $result['root']['children']);
        } else {
            $tree = $this->sections($result['root'], $images);
        }
        if (! $tree) {
            $this->invalid(__('There is nothing in this HTML that can be imported.'));
        }

        return ['tree' => $tree, 'warnings' => $this->warnings, 'count' => $result['count'], 'general' => $general];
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
            $this->invalid(__('A list item is empty. Take it out or give it a text.'));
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
                $this->invalid(__('A shape or menu button has nothing in it.'));
            }

            return $base + ['children' => []] + $this->node('fragment');
        }
        $this->container($item);
        $children = [];
        foreach ($item['children'] as $child) {
            if (in_array($tag, ['ul', 'ol'], true) !== ($child['tag'] === 'li')) {
                $this->invalid(__('Something other than a list item stands in a list. Put it outside the list.'));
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
                $this->warnings[] = __(':part: only what is inside it was taken along', ['part' => "<$tag>"]);
                array_push($out, ...$this->sections($item, $images));
            } elseif ($tag === 'img') {
                $field = $attrs['src'] ?? '';
                if (! isset($images[$field]) || $item['text'] !== '' || $item['children']) {
                    $this->invalid(__('An image isn’t on this page. Choose one of the images published here.'));
                }
                $extra = [];
                foreach (['phone', 'tablet'] as $device) {
                    $source = $attrs['data-'.$device] ?? null;
                    if ($source !== null) {
                        if (! isset($images[$source])) {
                            $this->invalid(__('An image isn’t on this page. Choose one of the images published here.'));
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
                    $this->warnings[] = __(':part: the list became cards', ['part' => "<$tag>"]);
                }
                $cards = [];
                foreach ($items as $card) {
                    if ($tag !== 'article' && $card['tag'] !== 'li') {
                        $this->invalid(__('Something other than a list item stands in a list. Put it outside the list.'));
                    }
                    if (! $card['children']) {
                        $cards[] = $this->node('card', $this->text($card));

                        continue;
                    }
                    $this->container($card);
                    $parts = $card['children'];
                    if (! $this->heading($parts[0]) || count($parts) > 2 || (isset($parts[1]) && $parts[1]['tag'] !== 'p')) {
                        $this->invalid(__('Give each card one heading, and at most one paragraph under it.'));
                    }
                    $cards[] = $this->node('card', $this->text($parts[0]), isset($parts[1]) ? $this->text($parts[1]) : '');
                }
                $grid = $this->node('card-group');
                $grid['children'] = $cards;
                $out[] = $grid;
            } elseif ($this->heading($item)) {
                $caption = ($nodes[$i + 1]['tag'] ?? null) === 'p' ? $this->text($nodes[++$i]) : '';
                if ($tag !== 'h1') {
                    $this->warnings[] = __(':part: the heading became an article header', ['part' => "<$tag>"]);
                }
                $out[] = $this->node($tag === 'h1' ? 'hero' : 'article-header', $this->text($item), $caption);
            } elseif ($tag === 'p') {
                $this->warnings[] = __('A paragraph on its own became the text of an article header');
                $out[] = $this->node('article-header', '', $this->text($item));
            } else {
                $this->invalid(__('A list item stands outside a list. Put it in a <ul> or <ol>.'));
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
            $this->invalid(__('Put every text in a heading or a paragraph, and take out empty blocks.'));
        }
    }

    /** @param array<string,mixed> $node */
    private function text(array $node): string
    {
        if ($node['children'] || $node['text'] === '') {
            $this->invalid(__('A heading, paragraph or link is empty, or has something else in it. Use only text, and put links on a line of their own.'));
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
