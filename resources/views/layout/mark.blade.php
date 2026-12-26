<svg aria-hidden="true" focusable="false" style="flex:none;vertical-align:middle;margin-inline-end:8px" viewBox="{{ \Illuminate\Support\Str::before($mark[0], ' none') }}"{!! str_ends_with($mark[0], ' none') ? ' preserveAspectRatio="none"' : '' !!} width="{{ $mark[1] }}" height="{{ $mark[2] }}">
@foreach ($mark[3] as $index => $part)
@php($paintId = 'sv-paint-'.$node['id'].'-'.$index)
@isset($part[6])
<defs>
@if ($part[6][0] === 'linear')
<linearGradient id="{{ $paintId }}" x1="{{ $part[6][1][0] }}" y1="{{ $part[6][1][1] }}" x2="{{ $part[6][1][2] }}" y2="{{ $part[6][1][3] }}">
@foreach ($part[6][2] as $stop)<stop offset="{{ $stop[0] }}" stop-color="{{ $stop[1] }}"/>@endforeach
</linearGradient>
@else
<radialGradient id="{{ $paintId }}" cx="{{ $part[6][1][0] }}" cy="{{ $part[6][1][1] }}" r="{{ $part[6][1][2] }}">
@foreach ($part[6][2] as $stop)<stop offset="{{ $stop[0] }}" stop-color="{{ $stop[1] }}"/>@endforeach
</radialGradient>
@endif
</defs>
@endisset
<path d="{{ $part[0] }}" fill="{{ isset($part[6]) ? 'url(#'.$paintId.')' : $part[1] }}" stroke="{{ $part[2] }}" stroke-width="{{ $part[3] / 10 }}" stroke-linejoin="round" fill-rule="{{ $part[5] ?? 'nonzero' }}"@if (!empty($part[4])) transform="{{ $part[4] }}"@endif/>
@endforeach
</svg>