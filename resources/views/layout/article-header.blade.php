<section class="{{ $node['classes'] }}">
    <h1>{{ $node['title'] }}</h1>
    @if ($node['caption'] !== '')
        <p>{{ $node['caption'] }}</p>
    @endif
</section>
