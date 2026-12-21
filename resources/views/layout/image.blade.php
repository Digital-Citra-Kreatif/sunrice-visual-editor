<figure class="{{ $node['classes'] }}">
    <img src="{{ $node['image']['url'] }}" alt="{{ ($node['decorative'] ?? false) ? '' : ($node['alt'] ?? $node['image']['alt']) }}"@if($node['image']['width'] && $node['image']['height']) width="{{ $node['image']['width'] }}" height="{{ $node['image']['height'] }}"@endif>
    @if ($node['caption'] !== '')
        <figcaption>{{ $node['caption'] }}</figcaption>
    @endif
</figure>
