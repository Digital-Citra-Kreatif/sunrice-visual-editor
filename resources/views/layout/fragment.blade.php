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
<{{ $node['element'] }}@isset($node['anchor']) id="{{ $node['anchor'] }}"@endisset{{ ($node['rail'] ?? false) ? ' tabindex=0' : '' }} class="sv-element{{ $node['fontClass'] ?? '' }}{{ isset($node['flow']) ? ' sv-flow-'.$node['flow'] : '' }}{{ isset($node['masthead']) ? ' sv-bar-'.$node['masthead'] : '' }}{{ isset($node['cover']) ? ' sv-cover-'.$node['cover'] : '' }} sv-e-{{ $node['id'] }}"@if ($node['element'] === 'a') href="{{ $node['href'] }}"@endif>@isset($node['mark'])<svg aria-hidden="true" focusable="false" style="flex:none;vertical-align:middle;margin-inline-end:8px" viewBox="{{ $node['mark'][0] }}" width="{{ $node['mark'][1] }}" height="{{ $node['mark'][2] }}">@foreach ($node['mark'][3] as $path)<path d="{{ $path[0] }}" fill="{{ $path[1] }}" stroke="{{ $path[2] }}" stroke-width="{{ $path[3] / 10 }}" stroke-linejoin="round"/>@endforeach</svg>@endisset{{ $node['label'] ?? ($node['title'] !== '' ? $node['title'] : $node['caption']) }}@foreach ($node['children'] as $child)@include('sunrice-visual-editor::layout.fragment', ['node' => $child, 'backdrop' => isset($node['cover']) && $loop->first])@endforeach
@if (!empty($node['menu']))
<details class="sv-menu"><summary aria-label="Menu"><span aria-hidden="true"></span></summary>
<nav aria-label="Menu">@foreach ($node['menu'] as $link)<a href="{{ $link['href'] }}">{{ $link['label'] }}</a>@endforeach</nav>
</details>
@endif
</{{ $node['element'] }}>
@endif
@endif
