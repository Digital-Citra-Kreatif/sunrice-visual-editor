<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Sunrice\VisualEditor\Layout\Scope;
use Symfony\Component\HttpFoundation\Response;

final class UncachedLayoutPage
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        if (Scope::forPage($request) !== null) {
            $response->headers->set('Cache-Control', 'private, no-store, max-age=0');
        }

        return $response;
    }
}
