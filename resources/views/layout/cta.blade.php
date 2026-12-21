<section class="{{ $node['classes'] }}">
    <h2>{{ $node['title'] }}</h2>
    @if ($node['caption'] !== '')
        <p>{{ $node['caption'] }}</p>
    @endif
    <a class="preset-action" href="{{ $node['href'] }}">{{ $node['label'] }}</a>
</section>
