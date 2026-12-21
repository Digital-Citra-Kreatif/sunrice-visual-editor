<div class="sve-layout">
@foreach ($nodes as $node)
    @include('sunrice-visual-editor::layout.'.$types[$node['type']]['renderer'], ['node' => $node])
@endforeach
</div>
