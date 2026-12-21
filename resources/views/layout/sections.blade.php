<div class="sve-layout">
@foreach ($nodes as $node)
    @continue($node['hidden'] ?? false)
    @include('sunrice-visual-editor::layout.'.$types[$node['type']]['renderer'], ['node' => $node])
@endforeach
</div>
