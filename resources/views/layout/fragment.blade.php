@if (!($node['hidden'] ?? false))
@if ($node['element'] === 'img')
<img class="sv-element sv-e-{{ $node['id'] }}" src="{{ $node['image']['url'] }}" alt="{{ ($node['decorative'] ?? false) ? '' : ($node['alt'] ?? $node['image']['alt']) }}">
@else
<{{ $node['element'] }} class="sv-element sv-e-{{ $node['id'] }}"@if ($node['element'] === 'a') href="{{ $node['href'] }}"@endif>{{ $node['label'] ?? ($node['title'] !== '' ? $node['title'] : $node['caption']) }}@foreach ($node['children'] as $child)@include('sunrice-visual-editor::layout.fragment', ['node' => $child])@endforeach</{{ $node['element'] }}>
@endif
@endif
