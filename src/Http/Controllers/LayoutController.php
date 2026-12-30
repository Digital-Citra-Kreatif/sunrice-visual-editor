<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Http\Controllers;

use Closure;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Database\QueryException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Sunrice\VisualEditor\Actions\ActivateLayoutRelease;
use Sunrice\VisualEditor\Actions\ApproveLayoutRevision;
use Sunrice\VisualEditor\Actions\DuplicateCanvasProject;
use Sunrice\VisualEditor\Actions\InstallLayoutFont;
use Sunrice\VisualEditor\Actions\RemoveCanvasProject;
use Sunrice\VisualEditor\Actions\RenameCanvasProject;
use Sunrice\VisualEditor\Actions\RequestLayoutReview;
use Sunrice\VisualEditor\Actions\ReturnLayoutRevision;
use Sunrice\VisualEditor\Actions\SaveCanvasDraft;
use Sunrice\VisualEditor\Actions\SaveLayoutDraft;
use Sunrice\VisualEditor\Actions\SaveLayoutTitle;
use Sunrice\VisualEditor\Actions\StoreCanvasProject;
use Sunrice\VisualEditor\Layout\Bindings;
use Sunrice\VisualEditor\Layout\BrandAssets;
use Sunrice\VisualEditor\Layout\CanvasDraft;
use Sunrice\VisualEditor\Layout\CanvasProject;
use Sunrice\VisualEditor\Layout\Editions;
use Sunrice\VisualEditor\Layout\FontImport;
use Sunrice\VisualEditor\Layout\FragmentImport;
use Sunrice\VisualEditor\Layout\ImportRelease;
use Sunrice\VisualEditor\Layout\KitTargets;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\LegacyLayout;
use Sunrice\VisualEditor\Layout\LiveLayout;
use Sunrice\VisualEditor\Layout\PreviewReceipt;
use Sunrice\VisualEditor\Layout\ProjectStyles;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Responsive;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\SectionLibrary;
use Sunrice\VisualEditor\Layout\SectionRegistry;
use Sunrice\VisualEditor\Layout\Versions;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SunriceBridge;
use Symfony\Component\HttpFoundation\Response;

final readonly class LayoutController
{
    public function show(Request $request, LegacyLayout $legacy, LayoutRenderer $renderer, LiveLayout $live): Response
    {
        [$scope, $user, $fields] = $this->context($request);
        $target = $scope->kitParent !== null;
        $query = $target ? ['kit' => $scope->key()] : $scope->query($request);
        if ($query !== [] && ! $target && ! $request->query->has('page')) {
            // An address that is kept opens the same page later, whatever pages this person has a part in by then.
            return redirect()->route('sunrice.admin.visual-editor.layout.show', $query + $request->query());
        }
        $actor = Scope::actor($user);
        $workspace = $request->query('copy', 'main');
        abort_unless(is_string($workspace) && ($workspace === 'main' || Str::isUuid($workspace)), 404);
        // An imported page is worked on where imports are on. One that was received from there is only looked at.
        $importing = ImportRelease::enabled() && FragmentImport::enabled($request);
        $editable = Scope::writable() && $scope->designer($user) && (FragmentImport::enabled($request) || ! str_starts_with($workspace, 'f5ed1700-'));
        $head = $scope->designer($user) ? Revisions::head($scope, $actor, $workspace)->value('revision') : null;
        abort_if($target && $head === null, 404);
        $inbox = $scope->reviewer($user) ? Revisions::requested($scope, $actor) : [];

        $publish = ! $target && $scope->publisher($user);
        $refusal = Releases::refusal($scope);
        if ($publish) {
            // A publish that was interrupted before the page cache heard of it, on any of their pages.
            Releases::settle(...array_filter(Scope::of($request, $user), static fn (Scope $page): bool => $page->publisher($user)));
        }
        $state = Releases::state($scope)->first();
        $active = Releases::selected($scope);
        if (! $target && $head === null && $active !== null && $scope->designer($user) && ! $request->query->has('copy')
            && str_starts_with((string) $active->workspace, 'f5ed1700-') && $importing) {
            // The live page is an imported one, which the main draft can't hold: on with their own latest, or start one from it.
            $copy = DB::table('sve_layout_heads as head')->join('sve_layout_revisions as revision', 'revision.id', '=', 'head.revision')
                ->where(['head.scope' => $scope->key(), 'head.actor' => $actor])->where('head.workspace', 'like', 'f5ed1700-%')
                ->orderByDesc('revision.created_at')->orderBy('head.workspace')->value('head.workspace');

            return redirect()->route('sunrice.admin.visual-editor.layout.show', $query + ['copy' => $copy ?? Revisions::workspace($scope, $actor, $active)]);
        }
        // The live page was made on another copy of the site, and they have no draft here: they see it and change it there, unless they ask for a page of this site's own.
        $foreign = ! $target && $head === null && $active !== null && ImportRelease::enabled() && ! $importing && $scope->designer($user)
            && ($workspace !== 'main' || ! $request->query->has('copy')) && str_starts_with((string) $active->workspace, 'f5ed1700-');
        $start = $foreign && $editable && Revisions::head($scope, $actor, 'main')->doesntExist()
            ? route('sunrice.admin.visual-editor.layout.show', $query + ['copy' => 'main'], absolute: false) : null;
        $editable = $editable && ! $foreign;
        $inbox = $publish ? array_values(array_unique([...$inbox, ...Releases::approvals($scope)->latest('expires_at')->limit(50)->pluck('revision')->all()])) : $inbox;
        $stage = match (true) {
            $head === null => null,
            ($active->revision ?? null) === $head => 'Active',
            Releases::approvals($scope)->where('revision', $head)
                ->where('expected_epoch', $state->epoch ?? null)->where('expires_at', '>', now())->exists() => 'Approved',
            ($review = Revisions::reviews($scope)->where('revision', $head)->first(['returned_at', 'requested_at'])) !== null => match (true) {
                $review->returned_at !== null => 'Changes asked for',
                // It went live since it was asked for, and was then taken back: it can be asked for again.
                Releases::audit($scope)->where('revision', $head)->whereIn('action', Releases::WENT_LIVE)->where('occurred_at', '>=', $review->requested_at)->exists() => 'Draft',
                default => 'In review',
            },
            default => 'Draft',
        };

        $inline = config('sunrice-visual-editor.layout.inline') === true && $editable;
        $images = config('sunrice-visual-editor.layout.inline') !== true || ($inline && SunriceBridge::mayPickMedia($user))
            ? $renderer->images($scope, $fields) : [];
        $shown = $target || $active === null ? null : $live->now($scope, $active, config('sunrice-visual-editor.layout.inline') === true && ! SunriceBridge::mayPickMedia($user) ? null : $fields);
        $describe = static fn (?\stdClass $revision): array => ['tree' => $renderer->follow(Revisions::tree($revision, $scope), $fields)] + Revisions::describe($revision, $scope);
        // Stored in the site's time zone, shown in the reader's.
        $time = static fn (string $stored): string => Carbon::parse($stored)->toIso8601String();
        $base = $describe(Revisions::get($scope, $active->revision ?? null));
        $person = Versions::people();
        $history = $publish ? Releases::all($scope)->latest('created_at')->limit(25)->get(['id', 'revision', 'created_at']) : collect();
        $publishers = Releases::audit($scope)->whereIn('to_release', $history->pluck('id'))->where('action', 'like', 'activate%')->pluck('actor', 'to_release');
        $audit = $publish ? Releases::audit($scope)->latest('id')->limit(25)->get(['action', 'actor', 'revision', 'to_release', 'occurred_at']) : collect();
        // What the reviewer asked for stays in sight while the designer works on it, in later drafts too.
        $returned = $scope->designer($user) ? Versions::returned($scope, $actor, $workspace) : null;
        $draft = Revisions::get($scope, $head);
        $newer = null;
        // Imported pages and layouts of sections don't mix in one draft.
        $imported = $active !== null && str_starts_with((string) $active->workspace, 'f5ed1700-');
        $mixes = $imported === str_starts_with($workspace, 'f5ed1700-') && (! $imported || $importing);
        if ($draft !== null && ! $target && Releases::overtaken($draft, $active)) {
            $newer = ['at' => $time($active->created_at), 'here' => ! $imported || $importing, 'url' => $mixes || ($imported && ! $importing) ? null : route('sunrice.admin.visual-editor.layout.show', $query + [
                'copy' => $imported || Revisions::head($scope, $actor, 'main')->exists()
                    ? Revisions::workspace($scope, $actor, $active) : 'main',
            ], absolute: false)];
        }
        $first = $scope->key() === Scope::forRequest($request)?->key();
        $response = Inertia::render('VisualEditor/Layouts', [
            'recoveryKey' => $scope->key().':'.$actor.':'.$workspace,
            'page' => $scope->path,
            'title' => $fields['@title'],
            // Those this person has a part in, when there is more than this one.
            'pages' => $target ? [] : $this->pages($request, $scope, $user),
            'locale' => $scope->locale,
            'workspace' => $workspace,
            'editable' => $editable,
            'received' => $foreign || ($head !== null && Scope::writable() && ! $editable),
            'start' => $start,
            'locked' => $legacy->locked($scope),
            'base' => $base,
            'release' => [
                'reviewer' => Scope::writable() && $scope->reviewer($user),
                'publisher' => $publish,
                'readOnly' => ! Scope::writable(),
                'available' => ! $target && $refusal === null,
                // Why not, for who would publish.
                'refusal' => $publish ? $refusal : null,
                'epoch' => $state->epoch ?? null,
                'active' => $state->release ?? null,
                // What visitors get of it now, and why when that is not what was published.
                'live' => $shown === null ? null : ['state' => $shown['state'], 'notes' => $shown['notes']],
                'history' => $history->map(static fn (\stdClass $item): array => [
                    'id' => $item->id, 'revision' => $item->revision, 'created_at' => $time($item->created_at),
                    'by' => $publishers->has($item->id) ? $person($publishers[$item->id]) : null,
                ])->all(),
                'audit' => $audit->map(static fn (\stdClass $item): array => [
                    'action' => $item->action, 'by' => $person($item->actor), 'revision' => $item->revision, 'occurred_at' => $time($item->occurred_at),
                ])->all(),
            ],
            // Without a draft of their own, designers start from what visitors see.
            'head' => $draft === null ? ['id' => null, 'parent' => null, 'savedAt' => null, 'release' => $mixes ? $active?->id : null, 'tree' => ($mixes || $foreign) && $scope->designer($user) ? $base['tree'] : $scope->initial]
                : ['release' => $newer === null ? $active?->id : $draft->release] + $describe($draft),
            // Someone published after this draft was started.
            'newer' => $newer,
            'stage' => $stage,
            'inbox' => $inbox,
            'returned' => $returned,
            'versions' => (object) Versions::describe($scope, [...$inbox, $head, $returned, $active->revision ?? null, ...$history->pluck('revision'), ...$audit->pluck('revision')], $time, $person),
            'fields' => $scope->fields,
            'media' => (object) array_map(static fn (array $image): int => $image['id'], $images),
            'inline' => $inline ? [
                'library' => SectionLibrary::enabled(),
                'projectStyles' => ProjectStyles::catalog(),
                'bindings' => Bindings::enabled() ? [
                    'path' => $scope->path,
                    'cards' => (object) array_intersect_key(array_filter($fields, 'is_array'), array_flip(array_keys($scope->fields, 'cards'))),
                ] : null,
                'submitUrl' => ! $target && ImportRelease::enabled() && Releases::available($scope)
                    ? route('sunrice.admin.visual-editor.layout.review', $query, absolute: false) : null,
                'pageRelease' => ! $target && ImportRelease::pages() && Releases::available($scope),
                'importRelease' => ! $target && ImportRelease::enabled() && Releases::available($scope),
                'kitUrl' => ! $target && FragmentImport::enabled($request) && config('sunrice-visual-editor.layout.kit_pages', []) !== [] && $first ? route('sunrice.admin.visual-editor.layout.kit-pages', absolute: false) : null,
                'canvasDraft' => ! $target && FragmentImport::enabled($request) ? route('sunrice.admin.visual-editor.layout.canvas-draft', $query + [
                    'copy' => $workspace, 'owner' => CanvasDraft::owner($scope, $user, $workspace),
                ], absolute: false) : null,
                'mediaPicker' => ! $target && FragmentImport::enabled($request) && SunriceBridge::mayPickMedia($user)
                    && app('router')->has('sunrice.admin.media.picker') ? route('sunrice.admin.media.picker', absolute: false) : null,
                'importUrl' => ! $target && FragmentImport::enabled($request) ? route('sunrice.admin.visual-editor.layout.import', $query, absolute: false) : null,
                'scope' => $scope->key(), 'locale' => $scope->locale, 'widths' => Responsive::widths(),
                'entry' => $target ? null : SunriceBridge::layoutTitle($scope, $user),
                'saveTitle' => route('sunrice.admin.visual-editor.layout.title', $query, absolute: false),
                'fontImport' => ! $target && FragmentImport::enabled($request) && ($faces = FontImport::pending())
                    ? ['url' => route('sunrice.admin.visual-editor.layout.import-font', $query, absolute: false), 'faces' => $faces] : null,
                'fontCss' => BrandAssets::css(),
                'images' => (object) $images,
                // The panel's own picker. It checks who may see the library, and who may upload, itself.
                'mediaLibrary' => SunriceBridge::mayPickMedia($user) && app('router')->has('sunrice.admin.media.picker')
                    ? route('sunrice.admin.media.picker', absolute: false) : null,
                'published' => (object) array_intersect_key(array_filter($fields, 'is_string'), array_flip(array_keys($scope->fields, 'text'))),
            ] : null,
            'endpoints' => [
                'save' => route('sunrice.admin.visual-editor.layout.save', $query, absolute: false),
                'review' => route('sunrice.admin.visual-editor.layout.review', $query, absolute: false),
                'preview' => route('sunrice.admin.visual-editor.layout.preview-link', $query, absolute: false),
                'approve' => route('sunrice.admin.visual-editor.layout.approve', $query, absolute: false),
                'return' => route('sunrice.admin.visual-editor.layout.return', $query, absolute: false),
                'activate' => route('sunrice.admin.visual-editor.layout.activate', $query, absolute: false),
                // The template editor shows all source: only for who may open it.
                'source' => Access::allowed($user) ? route('sunrice.admin.visual-editor.show', absolute: false) : null,
            ],
        ])->toResponse($request);

        return $response;
    }

    public function canvasDraft(Request $request, SaveCanvasDraft $save, StoreCanvasProject $store, RemoveCanvasProject $remove): Response
    {
        [$scope, $user] = $this->identity($request);
        abort_unless(FragmentImport::enabled($request) && Scope::writable() && $scope->designer($user), 403);
        $workspace = $request->query('copy');
        abort_unless(is_string($workspace) && ($workspace === 'main' || Str::isUuid($workspace)), 404);
        $owner = CanvasDraft::owner($scope, $user, $workspace);
        abort_unless($request->query('owner') === $owner, 403);
        abort_unless($request->header('Content-Type') === 'application/octet-stream', 415);
        $root = $owner;
        $index = $request->query('space', '0');
        abort_unless(is_string($index) && preg_match('/^[0-7]$/D', $index), 422);
        $owner = CanvasProject::key($root, (int) $index);
        $project = $request->query('project') === '1';
        $limit = $project ? CanvasProject::LIMIT : CanvasDraft::LIMIT;
        abort_if((int) $request->header('Content-Length') > $limit, 413);
        $input = stream_get_contents($request->getContent(true), $limit + 1);
        abort_if($input === false || strlen($input) > $limit, 413);
        abort_if(SunriceBridge::layoutFields($scope, $user) === null, 404);

        if ($project) {
            // A flat list of base64 file pairs. Bound JSON allocation before decoding.
            abort_if(substr_count($input, ',') > 584 || substr_count($input, '[') > 321 || substr_count($input, '{') > 65, 422);
            $body = json_decode($input, false, 5);
            abort_unless($body instanceof \stdClass, 422);

            return response()->json($this->write($scope, $user, 'project', function () use ($scope, $user, $owner, $body, $store, $remove, $root) {
                if (($body->action ?? null) === 'list') {
                    return ['projects' => CanvasProject::listing($root)];
                }
                if (($body->action ?? null) === 'rename') {
                    (new RenameCanvasProject)->handle($scope, $user, $owner, $body);

                    return ['renamed' => true];
                }
                if (($body->action ?? null) === 'duplicate') {
                    (new DuplicateCanvasProject)->handle($scope, $user, $owner, CanvasProject::key($root, $body->target ?? null), $body);

                    return ['duplicated' => true];
                }
                if (($body->action ?? null) === 'open') {
                    return CanvasProject::load($owner);
                }
                if (($body->action ?? null) === 'remove') {
                    $remove->handle($scope, $user, $owner, $body->revision ?? null);

                    return ['removed' => true];
                }
                abort_unless(($body->action ?? null) === 'store', 422);

                return $store->handle($scope, $user, $owner, $body);
            }), 200, ['Cache-Control' => 'private, no-store'], JSON_UNESCAPED_SLASHES);
        }

        return response()->json($this->write($scope, $user, 'canvas', function () use ($owner, $input, $scope, $user, $save) {
            $body = json_decode($input, false, 12);
            abort_unless($body instanceof \stdClass && is_string($body->source ?? null) && preg_match('/^[a-f0-9]{64}$/D', $body->source), 422);
            $slot = hash('sha256', $owner.$body->source);

            if (($body->action ?? null) === 'history') {
                return ['versions' => DB::table('sve_canvas_history')->where('slot', $slot)->orderByDesc('id')->limit(10)->get(['revision', 'saved_at'])];
            }
            if (($body->action ?? null) === 'previous') {
                return CanvasDraft::previous($slot, $scope, $user, $body->revision ?? null);
            }

            return ($body->action ?? null) === 'load'
                ? CanvasDraft::load($slot, $scope, $user)
                : $save->handle($scope, $user, $slot, $body);
        }));
    }

    public function save(Request $request, SaveLayoutDraft $save): Response
    {
        [$scope, $user] = $this->identity($request);
        abort_if(strlen($request->getContent()) > 300000, 413, SaveLayoutDraft::tooLarge());
        // Read literal text before TrimStrings and ConvertEmptyStringsToNull.
        // For binary imports the envelope also lives exclusively in these bytes.
        $binary = $request->header('Content-Type') === 'application/octet-stream';
        $literal = json_decode($request->getContent(), true, $binary ? 64 : 512);
        abort_unless(is_array($literal) && is_array($literal['tree'] ?? null), 422);
        $keys = ['workspace', 'base', 'operation', 'scope', 'release', 'source'];
        $envelope = $binary ? array_intersect_key($literal, array_flip($keys)) : $request->only($keys);
        // Validate only the envelope here. SectionRegistry validates every literal node
        // before storage, so the generic validator need not recursively copy the tree.
        $data = Validator::make($envelope, [
            'scope' => ['sometimes', 'string', 'size:64'],
            'workspace' => ['required', 'string', 'max:36'], 'base' => ['present', 'nullable', 'uuid'],
            'operation' => ['required', 'uuid'], 'release' => ['sometimes', 'nullable', 'uuid'], 'source' => ['sometimes', 'nullable', 'string', 'max:36'],
        ])->validate();
        abort_unless($data['workspace'] === 'main' || Str::isUuid($data['workspace']), 422);
        if ($scope->kitParent !== null) {
            abort_unless(str_starts_with($data['workspace'], 'f5ed1700-') && ($data['scope'] ?? null) === $scope->key(), 422);
        }
        if ($binary) {
            abort_unless($request->ajax() && str_starts_with($data['workspace'], 'f5ed1700-'), 422);
        }
        $result = $this->write($scope, $user, 'save', fn () => $save->handle($scope, $user, $data['workspace'], $data['base'], $data['operation'], $literal['tree'], $data['scope'] ?? null, array_key_exists('release', $data) ? $data['release'] : false, source: array_key_exists('source', $data) ? $data['source'] : false));

        return response()->json($result, isset($result['conflict']) ? 409 : 200);
    }

    public function kitPages(Request $request, LayoutRenderer $renderer): Response
    {
        [$scope, $user] = $this->context($request);
        abort_unless(KitTargets::enabled($request) && $scope->designer($user) && $scope->key() === Scope::forRequest($request)?->key(), 404);
        $media = SunriceBridge::mayPickMedia($user);
        $pages = [];
        foreach (KitTargets::pages($scope) as $name => $page) {
            $fields = SunriceBridge::layoutFields($page, $user);
            if ($fields !== null) {
                $pages[$name] = [
                    'key' => $page->key(), 'path' => $page->path, 'locale' => $page->locale,
                    'images' => (object) ($media ? $renderer->images($page, $fields) : []),
                ];
            }
        }

        return response()->json((object) $pages);
    }

    public function importFont(Request $request, InstallLayoutFont $install): Response
    {
        [$scope, $user] = $this->identity($request);
        $hash = $install->handle($request, $scope, $user);
        logger()->info('Visual editor installed approved font', ['scope' => $scope->key(), 'actor' => Scope::actor($user), 'sha256' => $hash]);

        return response()->json(['sha256' => $hash]);
    }

    public function import(Request $request, FragmentImport $parser, SectionRegistry $registry, LayoutRenderer $renderer, SaveLayoutDraft $save): Response
    {
        [$scope, $user] = $this->identity($request);
        abort_unless(FragmentImport::enabled($request) && Scope::writable() && $scope->designer($user), 403);
        abort_unless($request->header('Content-Type') === 'text/plain', 415);
        abort_if((int) $request->header('Content-Length') > 100000, 413, __('This HTML is too large to import. The limit is 100 KB: import it in parts.'));
        $actor = Scope::actor($user);
        $started = hrtime(true);
        $outcome = 'rejected';
        $revision = null;
        try {
            $fields = SunriceBridge::layoutFields($scope, $user);
            abort_if($fields === null, 404);
            $images = SunriceBridge::mayPickMedia($user) ? $renderer->images($scope, $fields) : [];
            $html = stream_get_contents($request->getContent(true), 100001);
            abort_if($html === false, 400);
            if (SunriceBridge::mayPickMedia($user)) {
                $images += $renderer->library($scope, $html);
            }
            $report = $parser->convert($html, $images, ! $request->hasHeader('X-Confirm-Import'));
            if (isset($report['paths'])) {
                $outcome = 'map-images';

                return response()->json($report);
            }
            $tree = $registry->validate($report['tree'], $scope->fields);
            abort_unless(Editions::single($tree), 422, SaveLayoutDraft::mixed());
            abort_if(strlen(json_encode($tree, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)) > SaveLayoutDraft::LIMIT, 413, __('This page is too large to import. Import it in parts.'));
            $dependencies = $renderer->dependencies($tree, $fields);
            $confirm = $request->header('X-Confirm-Import');
            $ticket = $confirm === null ? ['f5ed1700'.substr((string) Str::uuid(), 8), (string) now()->addMinutes(3)->timestamp] : explode('.', $confirm, 3);
            if (! isset($ticket[1]) || ! Str::isUuid($ticket[0]) || ! ctype_digit($ticket[1]) || (int) $ticket[1] < now()->timestamp) {
                $this->reviewAgain(__('The review was open for more than three minutes. Review the page again, then create the draft.'));
            }
            [$workspace,$expires] = $ticket;
            $signature = hash_hmac('sha256', serialize(['layout-import', $workspace, $expires, $actor, $scope->key(), $html, $report, $dependencies]), app('encrypter')->getKey());
            if ($confirm === null) {
                $outcome = 'preview';

                return response()->json(['tree' => $tree, 'warnings' => $report['warnings'], 'general' => $report['general'], 'count' => $report['count'], 'ticket' => "$workspace.$expires.$signature"]);
            }
            if (! hash_equals($signature, $ticket[2] ?? '')) {
                $this->reviewAgain(__('The page or its photos changed since the review. Review the page again, then create the draft.'));
            }
            // Stable across a lost acknowledgement and unique to this copy.
            array_walk_recursive($tree, static function (&$value, $key) use ($workspace) {
                if ($key === 'id' && is_string($value)) {
                    $value = substr($workspace, 0, -3).substr($value, -3);
                }
            });
            $result = $this->write($scope, $user, 'import', fn () => $save->handle($scope, $user, $workspace, null, $workspace, $tree, import: true));
            if (isset($result['conflict'])) {
                $this->reviewAgain(__('This draft was made already. Open it from the list of drafts, or review the page again to make another one.'));
            }
            $revision = $result['revision']['id'];
            $outcome = 'created';

            return response()->json(['workspace' => $workspace, 'revision' => $revision]);
        } finally {
            logger()->info('Visual editor import', ['actor' => $actor, 'scope' => $scope->key(), 'revision' => $revision, 'outcome' => $outcome, 'elapsed_ms' => (int) ((hrtime(true) - $started) / 1e6)]);
        }
    }

    /** The editor offers the review again, whatever language it says this in. */
    private function reviewAgain(string $message): never
    {
        throw new HttpResponseException(response()->json(['message' => $message, 'again' => true], 409));
    }

    public function title(Request $request, SaveLayoutTitle $save): Response
    {
        [$scope, $user] = $this->identity($request);
        abort_if(strlen($request->getContent()) > 4096, 413);
        $data = $request->validate(['scope' => ['required', 'string'], 'version' => ['required', 'integer', 'min:1'], 'title' => ['required', 'string', 'max:180']]);

        return response()->json($this->write($scope, $user, 'title', fn () => $save->handle($scope, $user, $data['scope'], (int) $data['version'], $data['title'])));
    }

    public function review(Request $request, RequestLayoutReview $review): Response
    {
        [$scope, $user] = $this->context($request);
        $data = $request->validate(['revision' => ['required', 'uuid'], 'name' => ['nullable', 'string', 'max:'.Versions::NAME]]);
        $this->write($scope, $user, 'review', fn () => $review->handle($scope, $user, $data['revision'], Versions::name($data['name'] ?? '')));

        return response()->json(['requested' => true]);
    }

    public function previewLink(Request $request): Response
    {
        [$scope, $user] = $this->context($request);
        $release = $request->query('release');
        if ($release !== null) {
            $release = $this->previewRelease($scope, $user, $release);

            return response()->json(['url' => URL::temporarySignedRoute('sunrice.admin.visual-editor.layout.preview', now()->addMinutes(3), [
                'revision' => $release->revision, 'release' => $release->id, 'actor' => Scope::actor($user), 'scope' => $scope->key(), ...$scope->query($request),
            ], absolute: false), 'revision' => $request->query('compact') === '1' ? ['id' => $release->revision]
                : Revisions::describe(Revisions::get($scope, $release->revision), $scope)]);
        }
        // A designer comparing their own draft already has both trees.
        $compact = $request->query('compact') === '1';
        $revision = $this->previewRevision($scope, $user, $request->query('revision'), $compact);
        $id = $revision->id ?? 'baseline';
        $compare = $revision !== null && $request->query('compare') === 'baseline';

        return response()->json([
            'url' => URL::temporarySignedRoute('sunrice.admin.visual-editor.layout.preview', now()->addMinutes(3), [
                'revision' => $id, 'actor' => Scope::actor($user), 'scope' => $scope->key(),
                ...($scope->kitParent !== null ? ['kit' => $scope->key()] : $scope->query($request)),
                ...($compare ? ['compare' => 'baseline'] : []),
            ], absolute: false),
            'revision' => $compact ? ['id' => $revision?->id] : Revisions::describe($revision, $scope),
        ]);
    }

    public function preview(Request $request, LayoutRenderer $renderer, LiveLayout $live, string $revision): Response
    {
        [$scope, $user, $fields] = $this->context($request);
        abort_unless($request->query('actor') === Scope::actor($user) && $request->query('scope') === $scope->key(), 404);
        if ($request->query('release') !== null) {
            // A published version as visitors get it, with the styles it was published with.
            $release = $this->previewRelease($scope, $user, $request->query('release'));
            $shown = $live->now($scope, $release);
            abort_if($shown['html'] === null, 409, implode(' ', $shown['notes']));

            return response()->json([
                'releaseEligible' => true, 'approvalReceipt' => null, 'publishable' => false,
                'imported' => str_starts_with((string) $release->workspace, 'f5ed1700-'),
                'revision' => $release->revision, 'html' => $shown['html'], 'css' => $shown['css'], 'notes' => $shown['notes'],
            ]);
        }
        $draft = $this->previewRevision($scope, $user, $revision);
        $tree = Revisions::tree($draft, $scope);
        $fields['@content'] = LayoutRenderer::FOLLOW;
        $rendered = $renderer->render($scope, $tree, $fields);

        $receipt = $draft !== null && $scope->reviewer($user) && $draft->actor !== Scope::actor($user)
            && Revisions::reviews($scope)->where('revision', $draft->id)->exists()
            ? PreviewReceipt::issue($scope, Scope::actor($user), $draft, $rendered)
            : null;

        // Readiness is advisory. Activation repeats the checks under the release lock.
        $publishable = false;
        if ($draft !== null && $scope->publisher($user) && Scope::writable()
            && Releases::available($scope) && ImportRelease::publishable($draft->workspace, $tree)) {
            $publishable = Releases::approvals($scope)->where('revision', $draft->id)
                ->where('expected_epoch', Releases::state($scope)->value('epoch'))
                ->where('expires_at', '>', now())->where('fingerprint', Releases::fingerprint($draft, $rendered))->exists()
                && Revisions::head($scope, $draft->actor, $draft->workspace)->where('revision', $draft->id)->exists();
        }

        // The Git baseline has no revision ACL. Use the same freshly
        // authorized published fields for both halves of this comparison.
        $previous = [];
        if ($request->query('compare') === 'baseline') {
            try {
                $baseline = $renderer->render($scope, $scope->initial, $fields);
                $previous['previous'] = ['revision' => null, 'html' => $baseline['html'], 'css' => $baseline['css']];
            } catch (ValidationException) {
                // A stale binding in Git must not hide a valid replacement.
                $previous['previous'] = null;
            }
        }

        return response()->json([
            ...$previous,
            'releaseEligible' => $scope->kitParent === null && $draft !== null && ImportRelease::publishable($draft->workspace, $tree),
            'approvalReceipt' => $receipt, 'publishable' => $publishable,
            // The live release this version would undo, for who approves or publishes it.
            'overtakes' => $draft !== null && $scope->kitParent === null && Releases::overtaken($draft, $active = Releases::selected($scope))
                ? ['release' => $active->id, 'at' => Carbon::parse($active->created_at)->toIso8601String()] : null,
            'imported' => $draft !== null && str_starts_with($draft->workspace, 'f5ed1700-'),
            // A page is stored as it is published: photos whose smaller copies aren't made by then stay full size on it.
            'uncopied' => array_column($tree, 'edition') === [] ? 0
                : SunriceBridge::photosWithoutCopies(array_values(array_unique(array_column(array_filter($rendered['content'], is_array(...)), 'id')))),
            'revision' => $draft?->id,
            'html' => $rendered['html'],
            'css' => $rendered['css'],
        ]);
    }

    public function approve(Request $request, ApproveLayoutRevision $approve): Response
    {
        [$scope, $user] = $this->identity($request);
        $data = $request->validate([
            'revision' => ['required', 'uuid'], 'expected' => ['present', 'nullable', 'uuid'],
            'receipt' => ['required', 'string', 'max:2048'], 'returned' => ['sometimes', 'nullable', 'string', 'date'],
        ]);
        $this->write($scope, $user, 'approve', fn () => $approve->handle($scope, $user, $data['revision'], $data['expected'], $data['receipt'], $data['returned'] ?? null));

        return response()->json(['approved' => true]);
    }

    public function sendBack(Request $request, ReturnLayoutRevision $return): Response
    {
        [$scope, $user] = $this->identity($request);
        $data = $request->validate(
            ['revision' => ['required', 'uuid'], 'note' => ['required', 'string', 'max:1000']],
            ['note.required' => __('Say what should change.'), 'note.max' => __('Keep the note under 1,000 characters.')],
        );
        // Lines stay; other control characters can't be stored everywhere and show nothing.
        $note = trim((string) preg_replace(['/\r\n?/', '/[\x00-\x08\x0B-\x1F\x7F]/'], ["\n", ''], $data['note']));
        abort_if($note === '', 422, __('Say what should change.'));
        $at = $this->write($scope, $user, 'return', fn () => $return->handle($scope, $user, $data['revision'], $note));

        return response()->json(['returned' => ['at' => $at->toIso8601String(), 'note' => $note]]);
    }

    public function activate(Request $request, ActivateLayoutRelease $activate): Response
    {
        [$scope, $user] = $this->identity($request);
        $data = $request->validate([
            'target' => ['present', 'nullable', 'uuid'], 'expected' => ['present', 'nullable', 'uuid'],
            'rollback' => ['required', 'boolean'], 'replace' => ['sometimes', 'nullable', 'uuid'],
        ]);

        $result = $this->write($scope, $user, 'activate', fn () => $activate->handle($scope, $user, $data['target'], $data['expected'], (bool) $data['rollback'], $data['replace'] ?? null));

        return response()->json($result);
    }

    /** @return array{Scope, Authenticatable, array<string, mixed>} */
    private function context(Request $request): array
    {
        [$scope, $user] = $this->identity($request);
        $fields = SunriceBridge::layoutFields($scope, $user);
        $copy = $request->query('copy');
        if ($fields === null && $scope->kitParent === null && ! $request->query->has('page')
            // The address of a private copy is about its own page, and no other.
            && ! (Str::isUuid($copy) && Revisions::head($scope, Scope::actor($user), $copy)->exists())) {
            // Opened without naming a page: one that is not published is no reason to hide the others.
            foreach (Scope::of($request, $user) as $other) {
                if (($fields = SunriceBridge::layoutFields($other, $user)) !== null) {
                    $scope = $other;
                    break;
                }
            }
        }
        abort_if($fields === null, 404);

        if (config('sunrice-visual-editor.layout.inline') === true && ! SunriceBridge::mayPickMedia($user)) {
            $fields = array_diff_key($fields, array_flip(array_keys($scope->fields, 'image')));
        }

        return [$scope, $user, $fields];
    }

    /** @return array{Scope, Authenticatable} */
    private function identity(Request $request): array
    {
        $user = $request->user(Access::guard());
        $pages = Scope::of($request, $user);
        $named = $request->query('page');
        $scope = $named === null ? $this->unnamed($request, $pages, $user) : array_find($pages, static fn (Scope $page): bool => $page->key() === $named);
        abort_unless($scope !== null && $user !== null, 404);

        // Only the private controller resolves kit destinations. Public rendering
        // and the CMS page cache always use the original scope.
        if ($request->query->has('kit')) {
            abort_unless(KitTargets::enabled($request) && $scope->designer($user) && $scope->key() === Scope::forRequest($request)?->key()
                && $request->routeIs('sunrice.admin.visual-editor.layout.show', 'sunrice.admin.visual-editor.layout.import',
                    'sunrice.admin.visual-editor.layout.save', 'sunrice.admin.visual-editor.layout.preview-link',
                    'sunrice.admin.visual-editor.layout.preview'), 404);
            foreach (KitTargets::pages($scope) as $page) {
                if ($request->query('kit') === $page->key()) {
                    return [$page, $user];
                }
            }
            abort(404);
        }

        return [$scope, $user];
    }

    /**
     * The page of an address that names none: the first, or the one a private copy is of.
     *
     * @param  list<Scope>  $pages
     */
    private function unnamed(Request $request, array $pages, ?Authenticatable $user): ?Scope
    {
        $copy = $request->query('copy');
        if ($user !== null && count($pages) > 1 && Str::isUuid($copy)) {
            $of = DB::table('sve_layout_heads')->where(['actor' => Scope::actor($user), 'workspace' => $copy])->pluck('scope')->all();
            $page = array_find($pages, static fn (Scope $page): bool => in_array($page->key(), $of, true));
        }

        return $page ?? $pages[0] ?? null;
    }

    /** @return list<array{url: string, path: string, locale: string, title: string, current: bool, task: ?string}> */
    private function pages(Request $request, Scope $current, Authenticatable $user): array
    {
        $pages = Scope::of($request, $user);
        if (count($pages) < 2) {
            return [];
        }
        $titles = SunriceBridge::layoutPageTitles($pages, $user);
        $pages = array_values(array_filter($pages, static fn (Scope $page): bool => isset($titles[$page->key()])));
        if (count($pages) < 2) {
            return [];
        }
        $tasks = Revisions::tasks($pages, $user);

        return array_map(static fn (Scope $page): array => [
            'url' => route('sunrice.admin.visual-editor.layout.show', ['page' => $page->key()], absolute: false),
            'path' => $page->path, 'locale' => $page->locale, 'title' => $titles[$page->key()],
            'current' => $page->key() === $current->key(), 'task' => $tasks[$page->key()] ?? null,
        ], $pages);
    }

    /** What is live is public. Earlier versions are for who may put them back. */
    private function previewRelease(Scope $scope, Authenticatable $user, mixed $id): \stdClass
    {
        abort_unless(is_string($id) && Str::isUuid($id) && $scope->kitParent === null, 404);
        $release = Releases::find($scope, $id);
        abort_unless($release !== null && ($scope->publisher($user) || Releases::selected($scope)?->id === $id), 404);

        return $release;
    }

    private function previewRevision(Scope $scope, Authenticatable $user, mixed $id, bool $compact = false): ?\stdClass
    {
        if ($id === null || $id === 'baseline') {
            return null;
        }
        abort_unless(is_string($id) && Str::isUuid($id), 404);
        $revision = $compact
            ? Revisions::all($scope)->where('id', $id)->first(['id', 'actor'])
            : Revisions::get($scope, $id);
        abort_unless($revision !== null, 404);
        $owner = $scope->designer($user) && $revision->actor === Scope::actor($user);
        $reviewer = $scope->reviewer($user) && Revisions::reviews($scope)->where('revision', $id)->exists();
        $publisher = $scope->publisher($user) && Releases::approvals($scope)->where('revision', $id)->exists();
        abort_unless($owner || $reviewer || $publisher || Releases::selected($scope)?->revision === $id, 404);

        return $revision;
    }

    /**
     * @template T
     *
     * @param  Closure(): T  $operation
     * @return T
     */
    private function write(Scope $scope, Authenticatable $user, string $action, Closure $operation): mixed
    {
        $started = hrtime(true);
        try {
            return $operation();
        } catch (QueryException $failure) {
            // A database exception can contain bound draft text. Keep it out of the default handler.
            logger()->warning('Visual editor layout storage unavailable', [
                'scope' => $scope->key(), 'actor' => Scope::actor($user), 'action' => $action,
                'outcome' => 'storage_failed', 'elapsed_ms' => (int) ((hrtime(true) - $started) / 1e6),
                'code' => $failure->getCode(),
            ]);
            // The value doesn't fit its column, or the statement the server: another try fails the same way.
            abort_if(in_array($failure->errorInfo[0] ?? null, ['22001', '54000'], true) || in_array($failure->errorInfo[1] ?? null, [1153, 1406], true), 413, SaveLayoutDraft::tooLarge());
            abort(503, __('Page layouts can’t be saved for a moment. Your work is still here: try again shortly.'));
        }
    }
}
