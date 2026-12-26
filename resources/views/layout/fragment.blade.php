@if (!($node['hidden'] ?? false) && !($node['missing'] ?? false))
@if ($node['element'] === 'img')
@isset($node['variants'])
<picture class="sv-responsive-picture">
@isset($node['variants']['phone'])
<source media="(max-width: {{ $breakpoints['phone'] }}px)" srcset="{{ ($node['sized']['phone'] ?? '') ?: $node['variants']['phone'] }}"{!! ($node['sized']['phone'] ?? '') === '' ? '' : ' sizes="100vw"' !!}>
@endisset
@isset($node['variants']['tablet'])
<source media="(min-width: {{ $breakpoints['phone'] + 1 }}px) and (max-width: {{ $breakpoints['tablet'] }}px)" srcset="{{ ($node['sized']['tablet'] ?? '') ?: $node['variants']['tablet'] }}"{!! ($node['sized']['tablet'] ?? '') === '' ? '' : ' sizes="100vw"' !!}>
@endisset
@endisset
<img @if($node['sized']['lazy'] ?? (($deferImages ?? false) && !($backdrop ?? false)))loading="lazy" decoding="async" @endif class="sv-element sv-e-{{ $node['id'] }}" src="{{ $node['image']['url'] }}" alt="{{ ($node['decorative'] ?? false) ? '' : ($node['alt'] ?? $node['image']['alt']) }}"{!! isset($node['sized']) ? \Sunrice\VisualEditor\Layout\LayoutRenderer::photoAttributes($node) : '' !!}>
@isset($node['variants'])
</picture>
@endisset
@elseif (isset($node['shape']))
<div class="sv-element sv-shape sv-e-{{ $node['id'] }}"@isset($node['anchor']) id="{{ $node['anchor'] }}"@endisset aria-hidden="true">@isset($node['mark'])@include('sunrice-visual-editor::layout.mark', ['mark' => $node['mark']])@endisset</div>
@elseif (($node['menu'] ?? null) === true)
@if (!empty($node['links']))
<div class="sv-element sv-menu-button sv-e-{{ $node['id'] }}"@isset($node['anchor']) id="{{ $node['anchor'] }}"@endisset><button type="button" tabindex="0" popovertarget="sv-menu-{{ $node['id'] }}" popovertargetaction="show" aria-label="Menu"><span aria-hidden="true"></span></button>
<nav popover autofocus tabindex="-1" id="sv-menu-{{ $node['id'] }}" aria-label="Menu"><button type="button" popovertarget="sv-menu-{{ $node['id'] }}" popovertargetaction="hide" aria-label="Close menu">×</button>@foreach ($node['links'] as $link)<a{!! \Sunrice\VisualEditor\Layout\LinkTarget::attributes($link['href']) !!}>{{ $link['label'] }}</a>@endforeach</nav></div>
@endif
@elseif (isset($node['fold']))
<details class="sv-element sv-fold sv-e-{{ $node['id'] }}"@isset($node['anchor']) id="{{ $node['anchor'] }}"@endisset{{ $node['fold'] === 'open' ? ' open' : '' }}><summary>@include('sunrice-visual-editor::layout.fragment', ['node' => $node['children'][0], 'backdrop' => false])</summary>
@foreach (array_slice($node['children'], 1) as $child)@include('sunrice-visual-editor::layout.fragment', ['node' => $child, 'backdrop' => false])@endforeach
</details>
@else
<{{ $node['element'] }}@isset($node['anchor']) id="{{ $node['anchor'] }}"@endisset{{ ($node['rail'] ?? false) ? ' tabindex=0' : '' }} class="sv-element{{ isset($node['edition']) ? ' sv-edition-'.$node['edition'] : '' }}{{ isset($node['skip']) ? ' sv-skip' : '' }}{{ $node['fontClass'] ?? '' }}{{ isset($node['flow']) ? ' sv-flow-'.$node['flow'] : '' }}{{ isset($node['masthead']) ? ' sv-bar-'.$node['masthead'] : '' }}{{ isset($node['cover']) ? ' sv-cover-'.$node['cover'] : '' }} sv-e-{{ $node['id'] }}"{!! $node['element'] === 'a' ? \Sunrice\VisualEditor\Layout\LinkTarget::attributes($node['href']) : '' !!}@isset($node['quiet']) aria-label="{{ $node['label'] }}"@endisset>@isset($node['mark'])@include('sunrice-visual-editor::layout.mark', ['mark' => $node['mark']])@endisset{{ isset($node['quiet'], $node['mark']) ? '' : ($node['label'] ?? ($node['title'] !== '' ? $node['title'] : $node['caption'])) }}@foreach ($node['children'] as $child)@include('sunrice-visual-editor::layout.fragment', ['node' => $child, 'backdrop' => isset($node['cover']) && $loop->first])@endforeach
@if (is_array($node['menu'] ?? null) && $node['menu'] !== [])
<details class="sv-menu"><summary aria-label="Menu"><span aria-hidden="true"></span></summary>
<nav aria-label="Menu">@foreach ($node['menu'] as $link)<a{!! \Sunrice\VisualEditor\Layout\LinkTarget::attributes($link['href']) !!}>{{ $link['label'] }}</a>@endforeach</nav>
</details>
@endif
</{{ $node['element'] }}>
@endif
@endif
