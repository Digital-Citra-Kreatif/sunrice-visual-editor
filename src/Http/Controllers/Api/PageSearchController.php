<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Http\Controllers\Api;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SunriceBridge;

/**
 * The panel's command palette (Cmd/Ctrl+K), on every page of the admin:
 * "Edit … in the template code" for the pages whose title has what was
 * typed. Each opens the editor on that page of the site.
 */
class PageSearchController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        /** @var array{q?: string|null} $input */
        $input = $request->validate(['q' => ['nullable', 'string', 'max:200']]);
        $search = trim($input['q'] ?? '');

        return response()->json(['items' => $search === '' ? [] : array_map(fn (array $page) => [
            'id' => 'visual-editor.'.$page['id'],
            'label' => __('Edit :title in the template code', ['title' => $page['title']]),
            'description' => $page['collection'].' · '.$page['path'],
            'group' => __('Template code (for developers)'),
            'icon' => 'layout-template',
            'url' => route('sunrice.admin.visual-editor.show', ['url' => $page['path']]),
        ], SunriceBridge::pages($search, Access::user()))]);
    }
}
