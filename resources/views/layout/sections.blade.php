@if (config('sunrice-visual-editor.layout.inline') === true)
<div class="sve-layout sve-inline-page"><div class="sve-sheet">
@else
<div class="sve-layout">
@endif
@foreach ($nodes as $node)
    @continue(($node['hidden'] ?? false) || ($node['missing'] ?? false))
    @include('sunrice-visual-editor::layout.'.(isset($node['element']) ? 'fragment' : $types[$node['type']]['renderer']), ['node' => $node])
@endforeach
</div>
@if (config('sunrice-visual-editor.layout.inline') === true)
</div>
@endif
