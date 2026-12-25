<article class="{{ $node['classes'] }}">
    @unless ($node['untitled'] ?? false)<h3>{{ $node['title'] }}</h3>
@endunless
    <p>{{ $node['caption'] }}</p>
</article>
