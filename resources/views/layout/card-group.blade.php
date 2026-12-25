<section class="{{ $node['classes'] }}">
    @if ($node['title'] !== '')
        <h2>{{ $node['title'] }}</h2>
    @endif
    <div class="cards">
        @foreach ($node['children'] as $card)
            @continue($card['hidden'] ?? false)
            @include('sunrice-visual-editor::layout.card', ['node' => $card])
        @endforeach
    </div>
</section>
