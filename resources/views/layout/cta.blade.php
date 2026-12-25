<section class="{{ $node['classes'] }}">
    @if ($node['title'] !== '')
        <h2>{{ $node['title'] }}</h2>
    @endif
    @if ($node['caption'] !== '')
        <p>{{ $node['caption'] }}</p>
    @endif
    <a class="preset-action"{!! \Sunrice\VisualEditor\Layout\LinkTarget::attributes($node['href']) !!}>{{ $node['label'] }}</a>
</section>
