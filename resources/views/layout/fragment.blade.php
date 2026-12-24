@if (!($node['hidden'] ?? false))
@if ($node['element'] === 'img')
@isset($node['variants'])
<picture class="sv-responsive-picture">
@isset($node['variants']['phone'])
<source media="(max-width: {{ $breakpoints['phone'] }}px)" srcset="{{ $node['variants']['phone'] }}">
@endisset
@isset($node['variants']['tablet'])
<source media="(min-width: {{ $breakpoints['phone'] + 1 }}px) and (max-width: {{ $breakpoints['tablet'] }}px)" srcset="{{ $node['variants']['tablet'] }}">
@endisset
@endisset
<img @if(($deferImages ?? false) && !($backdrop ?? false))loading="lazy" decoding="async" @endif class="sv-element sv-e-{{ $node['id'] }}" src="{{ $node['image']['url'] }}" alt="{{ ($node['decorative'] ?? false) ? '' : ($node['alt'] ?? $node['image']['alt']) }}">
@isset($node['variants'])
</picture>
@endisset
@else
<{{ $node['element'] }}@isset($node['anchor']) id="{{ $node['anchor'] }}"@endisset class="sv-element{{ isset($node['cover']) ? ' sv-cover-'.$node['cover'] : '' }} sv-e-{{ $node['id'] }}"@if ($node['element'] === 'a') href="{{ $node['href'] }}"@endif>{{ $node['label'] ?? ($node['title'] !== '' ? $node['title'] : $node['caption']) }}@foreach ($node['children'] as $child)@include('sunrice-visual-editor::layout.fragment', ['node' => $child, 'backdrop' => isset($node['cover']) && $loop->first])@endforeach</{{ $node['element'] }}>
@endif
@endif
