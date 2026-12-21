<section class="{{ $node['classes'] }}">
    <h2>{{ $node['title'] }}</h2>
    <div class="cards">
        @foreach ($node['children'] as $card)
            @continue($card['hidden'] ?? false)
            @include('sunrice-visual-editor::layout.card', ['node' => $card])
        @endforeach
    </div>
</section>
