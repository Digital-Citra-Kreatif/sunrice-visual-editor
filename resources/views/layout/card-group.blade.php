<section class="space-{{ $node['spacing'] }}">
    <h2>{{ $node['title'] }}</h2>
    <div class="cards">
        @foreach ($node['children'] as $card)
            @include('sunrice-visual-editor::layout.card', ['node' => $card])
        @endforeach
    </div>
</section>
