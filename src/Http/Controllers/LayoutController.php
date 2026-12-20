<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Http\Controllers;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Sunrice\VisualEditor\Actions\RequestLayoutReview;
use Sunrice\VisualEditor\Actions\SaveLayoutDraft;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\LegacyLayout;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SunriceBridge;
use Symfony\Component\HttpFoundation\Response;

final readonly class LayoutController
{
    public function show(Request $request, LegacyLayout $legacy, LayoutRenderer $renderer): Response
    {
        [$scope, $user, $fields] = $this->context($request);
        $actor = Scope::actor($user);
        $workspace = $request->query('copy', 'main');
        abort_unless(is_string($workspace) && ($workspace === 'main' || Str::isUuid($workspace)), 404);
        $head = $scope->designer($user) ? Revisions::head($scope, $actor, $workspace)->value('revision') : null;
        $inbox = $scope->reviewer($user) ? Revisions::reviews($scope)->where('reviewer', $actor)->latest('requested_at')->limit(50)->pluck('revision')->all() : [];

        $response = Inertia::render('VisualEditor/Layouts', [
            'recoveryKey' => $scope->key().':'.$actor.':'.$workspace,
            'page' => $scope->path,
            'locale' => $scope->locale,
            'workspace' => $workspace,
            'editable' => Scope::writable() && $scope->designer($user),
            'locked' => $legacy->locked($scope),
            'base' => Revisions::describe(null, $scope),
            'head' => Revisions::describe(Revisions::get($scope, $head), $scope),
            'inbox' => $inbox,
            'fields' => $scope->fields,
            'media' => (object) $renderer->mediaOptions($scope, $fields),
            'endpoints' => [
                'save' => route('sunrice.admin.visual-editor.layout.save', absolute: false),
                'review' => route('sunrice.admin.visual-editor.layout.review', absolute: false),
                'preview' => route('sunrice.admin.visual-editor.layout.preview-link', absolute: false),
                'source' => route('sunrice.admin.visual-editor.show', absolute: false),
            ],
        ])->toResponse($request);

        return $this->private($response);
    }

    public function save(Request $request, SaveLayoutDraft $save): Response
    {
        [$scope, $user] = $this->context($request);
        abort_if(strlen($request->getContent()) > 300000, 413);
        $data = $request->validate([
            'workspace' => ['required', 'string', 'max:36'], 'base' => ['present', 'nullable', 'uuid'],
            'operation' => ['required', 'uuid'], 'tree' => ['present', 'array'],
        ]);
        abort_unless($data['workspace'] === 'main' || Str::isUuid($data['workspace']), 422);
        // Read literal text from the JSON body, before TrimStrings and ConvertEmptyStringsToNull.
        $literal = json_decode($request->getContent(), true);
        abort_unless(is_array($literal), 422);
        $result = $save->handle($scope, $user, $data['workspace'], $data['base'], $data['operation'], $literal['tree'] ?? null);

        return $this->private(response()->json($result, isset($result['conflict']) ? 409 : 200));
    }

    public function review(Request $request, RequestLayoutReview $review): Response
    {
        [$scope, $user] = $this->context($request);
        $data = $request->validate(['revision' => ['required', 'uuid']]);
        $review->handle($scope, $user, $data['revision']);

        return $this->private(response()->json(['requested' => true]));
    }

    public function previewLink(Request $request): Response
    {
        [$scope, $user] = $this->context($request);
        $revision = $this->previewRevision($scope, $user, $request->query('revision'));
        $id = $revision->id ?? 'baseline';

        return $this->private(response()->json([
            'url' => URL::temporarySignedRoute('sunrice.admin.visual-editor.layout.preview', now()->addMinutes(3), [
                'revision' => $id, 'actor' => Scope::actor($user), 'scope' => $scope->key(),
            ], absolute: false),
            'revision' => Revisions::describe($revision, $scope),
        ]));
    }

    public function preview(Request $request, LayoutRenderer $renderer, string $revision): Response
    {
        [$scope, $user, $fields] = $this->context($request);
        abort_unless($request->query('actor') === Scope::actor($user) && $request->query('scope') === $scope->key(), 404);
        $draft = $this->previewRevision($scope, $user, $revision);
        $rendered = $renderer->render($scope, Revisions::tree($draft, $scope), $fields);

        return $this->private(response()->json([
            'revision' => $draft?->id,
            'html' => $rendered['html'],
            'css' => $rendered['css'],
        ]));
    }

    /** @return array{Scope, Authenticatable, array<string, mixed>} */
    private function context(Request $request): array
    {
        $scope = Scope::forRequest($request);
        $user = $request->user(Access::guard());
        abort_unless($scope !== null && $user !== null && ($scope->designer($user) || $scope->reviewer($user)), 404);
        $fields = SunriceBridge::layoutFields($scope, $user);
        abort_if($fields === null, 404);

        return [$scope, $user, $fields];
    }

    private function previewRevision(Scope $scope, Authenticatable $user, mixed $id): ?\stdClass
    {
        if ($id === null || $id === 'baseline') {
            return null;
        }
        abort_unless(is_string($id) && Str::isUuid($id), 404);
        $revision = Revisions::get($scope, $id);
        abort_unless($revision !== null, 404);
        $owner = $scope->designer($user) && $revision->actor === Scope::actor($user);
        $reviewer = $scope->reviewer($user) && Revisions::reviews($scope)->where(['revision' => $id, 'reviewer' => Scope::actor($user)])->exists();
        abort_unless($owner || $reviewer, 404);

        return $revision;
    }

    private function private(Response $response): Response
    {
        $response->headers->set('Cache-Control', 'private, no-store, max-age=0');
        $response->headers->set('X-Robots-Tag', 'noindex, nofollow');
        $response->headers->set('Referrer-Policy', 'no-referrer');
        if ($response instanceof JsonResponse) {
            $response->headers->set('X-Content-Type-Options', 'nosniff');
        }

        return $response;
    }
}
