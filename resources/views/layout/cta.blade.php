<section class="{{ $node['classes'] }}">
    @unless ($node['untitled'] ?? false)<h2>{{ $node['title'] }}</h2>
@endunless
    @if ($node['caption'] !== '')
        <p>{{ $node['caption'] }}</p>
    @endif
    <a class="preset-action"{!! \Sunrice\VisualEditor\Layout\LinkTarget::attributes($node['href']) !!}>{{ $node['label'] }}</a>
</section>
