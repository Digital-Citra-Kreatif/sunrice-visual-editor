<section class="{{ $node['classes'] }}">
    @unless ($node['untitled'] ?? false)<h2>{{ $node['title'] }}</h2>
@endunless
    <div class="cards">
        @foreach ($node['children'] as $card)
            @continue($card['hidden'] ?? false)
            @include('sunrice-visual-editor::layout.card', ['node' => $card])
        @endforeach
    </div>
</section>
