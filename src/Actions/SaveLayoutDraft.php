<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Sunrice\VisualEditor\Layout\Bindings;
use Sunrice\VisualEditor\Layout\FragmentImport;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\SectionRegistry;
use Sunrice\VisualEditor\Support\SunriceBridge;
use Throwable;

final readonly class SaveLayoutDraft
{
    /** Bytes of a stored layout. */
    public const LIMIT = 262144;

    /** Drafts one person can have of a page: their main one and private copies. */
    public const COPIES = 100;

    public const TOO_LARGE = 'This page is too large to save. Remove some sections or shorten long texts, and it saves again. Your changes are still here.';

    public function __construct(private SectionRegistry $registry, private LayoutRenderer $renderer, private PruneLayoutDrafts $prune) {}

    /**
     * @param  array{origin: string, origin_published_at: \DateTimeInterface}|null  $received  from a signed file of another site, not from a browser
     * @param  string|false|null  $release  the release this work was started from, null for the original page; false when the sender doesn't say
     * @return array<string, mixed>
     */
    public function handle(Scope $scope, Authenticatable $user, string $workspace, ?string $base, string $operation, mixed $input, ?string $expectedScope = null, string|false|null $release = false, ?array $received = null): array
    {
        abort_unless(Scope::writable() && $scope->designer($user), 403);
        $published = SunriceBridge::layoutFields($scope, $user);
        abort_if($published === null, 404);
        $actor = Scope::actor($user);
        $tree = $this->registry->validate($input, $scope->fields);
        if ($expectedScope !== null || Bindings::present($tree)) {
            abort_unless($expectedScope === $scope->key(), 422, 'Page or language changed. Reload this workspace.');
        }
        if (array_column($tree, 'element') !== []) {
            abort_unless(str_starts_with($workspace, 'f5ed1700-'), 403);
            abort_unless($received !== null || FragmentImport::enabled(request()), 403, 'Imported pages are changed on the copy of the site they were made on, and sent here again.');
        }
        abort_unless(SunriceBridge::mayUseLayoutMedia($user, $tree), 403);
        $encoded = json_encode($tree, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        abort_if(strlen($encoded) > self::LIMIT, 413, self::TOO_LARGE);
        $digest = hash('sha256', $encoded);
        $receipt = Revisions::all($scope)->where(['actor' => $actor, 'operation' => $operation])->first();
        if ($receipt !== null) {
            abort_unless($receipt->parent === $base && $receipt->workspace === $workspace && $receipt->digest === $digest, 409, 'This operation ID is already in use.');

            return ['revision' => Revisions::describe($receipt, $scope)];
        }
        $this->renderer->dependencies($tree, $published);
        abort_if(is_string($release) && Releases::find($scope, $release) === null, 422, 'Page or language changed. Reload this workspace.');
        if ($release === false) {
            $release = match (true) {
                $base !== null => Revisions::get($scope, $base)?->release,
                // An import is made to replace the page as it is now.
                str_starts_with($workspace, 'f5ed1700-') => Releases::selected($scope)?->id,
                default => null,
            };
        }

        abort_if($base === null && $received === null && Revisions::head($scope, $actor, $workspace)->doesntExist()
            && Revisions::copies($scope, $actor)->count() >= self::COPIES,
            409, 'You have '.self::COPIES.' drafts and copies of this page, the most one person can keep. Ask your developer to remove old copies, then try again.');

        $saved = DB::transaction(function () use ($scope, $actor, $workspace, $base, $operation, $tree, $encoded, $digest, $release, $received): array {
            // A continuing draft already has a head. Create the first one with its revision.
            if ($base === null) {
                DB::table('sve_layout_heads')->insertOrIgnore(['scope' => $scope->key(), 'actor' => $actor, 'workspace' => $workspace]);
            }
            $id = (string) Str::uuid();
            // The first statement obtains the write lock even on SQLite. A retry whose head
            // advanced returns its original receipt after observing that conditional write.
            $changed = Revisions::head($scope, $actor, $workspace)->where('revision', $base)->update(['revision' => $id]);
            $previous = Revisions::all($scope)->where(['actor' => $actor, 'operation' => $operation])->first();
            if ($previous !== null) {
                abort_unless($previous->parent === $base && $previous->workspace === $workspace && $previous->digest === $digest, 409, 'This operation ID is already in use.');
                if ($changed === 1) {
                    Revisions::head($scope, $actor, $workspace)->update(['revision' => $base]);
                }

                return ['revision' => Revisions::describe($previous, $scope)];
            }
            if ($changed === 0) {
                $head = Revisions::head($scope, $actor, $workspace)->value('revision');

                return ['conflict' => Revisions::describe(Revisions::get($scope, $head), $scope)];
            }

            $savedAt = now()->toDateTimeString();
            DB::table('sve_layout_revisions')->insert([
                'id' => $id, 'scope' => $scope->key(), 'actor' => $actor, 'workspace' => $workspace,
                'operation' => $operation, 'parent' => $base, 'schema_version' => SectionRegistry::VERSION,
                'digest' => $digest, 'tree' => $encoded, 'created_at' => $savedAt, 'release' => $release, ...$received ?? [],
            ]);

            return ['revision' => ['id' => $id, 'parent' => $base, 'savedAt' => $savedAt, 'release' => $release, 'tree' => $tree]];
        }, 3);
        if (! isset($saved['conflict'])) {
            try {
                $this->prune->handle($scope->key(), $actor, $workspace);
            } catch (Throwable $failure) {
                // The draft is saved. The next save cleans up.
                logger()->warning('Visual editor: older autosaves could not be removed', ['scope' => $scope->key(), 'exception' => $failure::class, 'code' => $failure->getCode()]);
            }
        }

        return $saved;
    }
}
