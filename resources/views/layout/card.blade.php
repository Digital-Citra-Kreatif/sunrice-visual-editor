<article class="{{ $node['classes'] }}">
    @if ($node['title'] !== '')
        <h3>{{ $node['title'] }}</h3>
    @endif
    <p>{{ $node['caption'] }}</p>
</article>
