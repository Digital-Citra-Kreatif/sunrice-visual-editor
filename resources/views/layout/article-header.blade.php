<section class="{{ $node['classes'] }}">
    @if ($node['title'] !== '')
        <h1>{{ $node['title'] }}</h1>
    @endif
    @if ($node['caption'] !== '')
        <p>{{ $node['caption'] }}</p>
    @endif
</section>
