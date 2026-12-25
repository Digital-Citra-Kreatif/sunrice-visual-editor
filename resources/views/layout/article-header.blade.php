<section class="{{ $node['classes'] }}">
    @unless ($node['untitled'] ?? false)<h1>{{ $node['title'] }}</h1>
@endunless
    @if ($node['caption'] !== '')
        <p>{{ $node['caption'] }}</p>
    @endif
</section>
