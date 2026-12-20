<figure class="space-{{ $node['spacing'] }}">
    <img src="{{ $node['image']['url'] }}" alt="{{ $node['image']['alt'] }}">
    @if ($node['caption'] !== '')
        <figcaption>{{ $node['caption'] }}</figcaption>
    @endif
</figure>
