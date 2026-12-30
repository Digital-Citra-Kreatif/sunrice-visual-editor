<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final readonly class PrivateLayout
{
    public function __construct(private ThrottleRequests $throttle) {}

    public function handle(Request $request, Closure $next): Response
    {
        try {
            $response = $this->throttle->handle($request, $next, 180, 1, 'sve-layout');
        } catch (Throwable $failure) {
            if ($failure instanceof HttpExceptionInterface) {
                throw $failure;
            }
            logger()->warning('Visual editor layout request limiter unavailable', ['exception_type' => $failure::class, 'code' => $failure->getCode()]);
            $response = response()->json(['message' => __('Page layouts can’t be reached for a moment. Your work is still here: try again shortly.')], 503);
        }
        $response->headers->set('Cache-Control', 'private, no-store, max-age=0');
        $response->headers->set('X-Robots-Tag', 'noindex, nofollow');
        $response->headers->set('Referrer-Policy', 'no-referrer');
        $response->headers->set('X-Content-Type-Options', 'nosniff');

        return $response;
    }
}
