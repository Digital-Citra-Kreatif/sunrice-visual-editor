<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SourceWrites;
use Symfony\Component\HttpFoundation\Response;

/**
 * Lets a request to the editor's API through only for someone who has the
 * permission it takes: `EditorAccess::class.':source-edit'` for what changes a
 * file, nothing more than opening the editor for what reads. The layout
 * screens take a layout permission (`:layouts`), which opens no template. The API
 * answers a refusal as JSON; the editor's page (`:page`) with the panel's
 * own error page. The command palette's searches (`:search`) answer
 * someone who may not open the editor with nothing found, not a refusal.
 * Comes after the panel's sign-in middleware.
 */
final class EditorAccess
{
    public function handle(Request $request, Closure $next, string $needs = 'open'): Response
    {
        $permission = match ($needs) {
            'build' => Access::BUILD,
            'code', 'source-code' => Access::CODE,
            'source-edit' => Access::EDIT,
            'layouts' => Access::LAYOUTS,
            default => Access::OPEN,
        };
        if (! Access::may($request->user(Access::guard()), $permission)) {
            // Who works on templates only: as for a page someone has no part in.
            abort_if($needs === 'layouts' && Access::allowed($request->user(Access::guard())), 404);
            // Someone who opens an address in the browser gets a page to read, not JSON.
            abort_if($needs === 'page' || in_array('text/html', $request->getAcceptableContentTypes(), true), 403);
            if ($needs === 'search' && $request->isMethod('GET')) {
                return response()->json(['items' => []]);
            }

            return response()->json([
                'reason' => 'forbidden',
                'message' => match ($permission) {
                    Access::BUILD => 'You may not run the site\'s build from the visual editor.',
                    Access::CODE => 'You may not edit template code in the visual editor.',
                    Access::EDIT => 'You may look at this in the visual editor, not change it.',
                    default => 'You may not use the visual editor.',
                },
            ], 403);
        }

        if (in_array($needs, ['source-edit', 'source-code', 'build'], true) && ! SourceWrites::allowed()) {
            return response()->json(['reason' => 'source_read_only', 'message' => SourceWrites::MESSAGE], 403);
        }

        return $next($request);
    }
}
