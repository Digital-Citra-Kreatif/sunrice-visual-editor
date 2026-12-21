<section class="space-{{ $node['spacing'] }}">
    <h1>{{ $node['title'] }}</h1>
    @if ($node['caption'] !== '')
        <p>{{ $node['caption'] }}</p>
    @endif
</section>
