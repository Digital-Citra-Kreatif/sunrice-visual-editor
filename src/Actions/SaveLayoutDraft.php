<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use stdClass;
use Sunrice\VisualEditor\Layout\Bindings;
use Sunrice\VisualEditor\Layout\Editions;
use Sunrice\VisualEditor\Layout\FragmentImport;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\Lineage;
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

    public static function tooLarge(): string
    {
        return __('This page is too large to save. Remove some sections or shorten long texts, and it saves again. Your changes are still here.');
    }

    public static function mixed(): string
    {
        return __('This page has parts of two imports that can’t stand on one page. Import the whole page again, or go back to an earlier version.');
    }

    public function __construct(private SectionRegistry $registry, private LayoutRenderer $renderer, private PruneLayoutDrafts $prune) {}

    /**
     * @param  array{origin: string, origin_published_at: \DateTimeInterface}|null  $received  from a signed file of another site, not from a browser
     * @param  string|false|null  $release  the release this work was started from, null for the original page; false when the sender doesn't say
     * @param  string|false|null  $source  the draft of theirs that a new one is a copy of, by its workspace; false when the sender is a page from before that was asked
     * @param  bool  $import  a design that was just converted here, made to replace the page as it is now
     * @return array<string, mixed>
     */
    public function handle(Scope $scope, Authenticatable $user, string $workspace, ?string $base, string $operation, mixed $input, ?string $expectedScope = null, string|false|null $release = false, ?array $received = null, string|false|null $source = false, bool $import = false): array
    {
        abort_unless(Scope::writable() && $scope->designer($user), 403);
        $published = SunriceBridge::layoutFields($scope, $user);
        abort_if($published === null, 404);
        $actor = Scope::actor($user);
        $tree = $this->registry->validate($input, $scope->fields);
        if ($expectedScope !== null || Bindings::present($tree)) {
            abort_unless($expectedScope === $scope->key(), 422, __('This is a draft of another page or language. Reload the page.'));
        }
        if (array_column($tree, 'element') !== []) {
            abort_unless(str_starts_with($workspace, 'f5ed1700-'), 403);
            abort_unless($received !== null || FragmentImport::enabled(request()), 403, __('Imported pages are changed on the copy of the site they were made on, and sent here again.'));
        }
        abort_unless(Editions::single($tree), 422, self::mixed());
        abort_unless(SunriceBridge::mayUseLayoutMedia($user, $tree), 403);
        $encoded = json_encode($tree, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        abort_if(strlen($encoded) > self::LIMIT, 413, self::tooLarge());
        $digest = hash('sha256', $encoded);
        $receipt = Revisions::all($scope)->where(['actor' => $actor, 'operation' => $operation])->first();
        if ($receipt !== null) {
            abort_unless($receipt->parent === $base && $receipt->workspace === $workspace && $receipt->digest === $digest, 409, __('This could not be saved. Reload the page and try again.'));

            return ['revision' => Revisions::describe($receipt, $scope)];
        }
        $this->renderer->dependencies($tree, $published);
        abort_if(is_string($release) && Releases::find($scope, $release) === null, 422, __('This is a draft of another page or language. Reload the page.'));
        if ($release === false) {
            $release = match (true) {
                $base !== null => Revisions::get($scope, $base)?->release,
                str_starts_with($workspace, 'f5ed1700-') => Releases::selected($scope)?->id,
                default => null,
            };
        }
        $answer = $release;
        if (is_string($release) && $received === null && ! $import) {
            [$release, $known] = $this->started($scope, $actor, $workspace, $base, $base === null && is_string($source) ? $source : $workspace, $release, $tree, $published);
            // Told only to who can do something with it: an older page would save again and again.
            $answer = $known || $source === false ? $answer : $release;
        }

        abort_if($base === null && $received === null && Revisions::head($scope, $actor, $workspace)->doesntExist()
            && Revisions::copies($scope, $actor)->count() >= self::COPIES,
            409, __('You have :count drafts and copies of this page, the most one person can keep. Ask your developer to remove old copies, then try again.', ['count' => self::COPIES]));

        $saved = DB::transaction(function () use ($scope, $actor, $workspace, $base, $operation, $tree, $encoded, $digest, $release, $answer, $received): array {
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
                abort_unless($previous->parent === $base && $previous->workspace === $workspace && $previous->digest === $digest, 409, __('This could not be saved. Reload the page and try again.'));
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

            return ['revision' => ['id' => $id, 'parent' => $base, 'savedAt' => $savedAt, 'release' => $answer, 'tree' => $tree]];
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

    /**
     * The version this work was started from. That it is the live one comes from the
     * browser, and keeps everybody from being warned, so it has to be seen: the live
     * page was saved in this draft, by the save before or by this one. Otherwise what
     * the draft had stands, or nothing for a new one.
     *
     * @param  string  $from  the workspace this draft goes on in, or is a copy of
     * @param  list<array<string, mixed>>  $tree
     * @param  array<string, mixed>  $published
     * @return array{?string, bool} the version, and whether the live page is known to have been saved in it
     */
    private function started(Scope $scope, string $actor, string $workspace, ?string $base, string $from, string $release, array $tree, array $published): array
    {
        $live = Releases::selected($scope);
        // Their own work that went live has everything of it.
        if ($live === null || $live->id !== $release || ($live->actor === $actor && in_array($live->workspace, [$workspace, $from], true))) {
            return [$release, true];
        }
        // What is damaged can't be compared, and is no reason to refuse new work.
        $read = fn (?stdClass $revision): ?array => $revision === null || $revision->digest !== hash('sha256', $revision->tree) ? null
            : $this->renderer->follow(Revisions::tree($revision, $scope), $published);
        $current = $read(Revisions::get($scope, $live->revision));
        $drafts = static fn (): Builder => Revisions::all($scope)->where(['actor' => $actor, 'workspace' => $from]);
        if ($drafts()->where('release', $release)->doesntExist()) {
            return $current !== null && Lineage::same($this->renderer->follow($tree, $published), $current)
                ? [$release, true] : [Revisions::get($scope, $base)->release ?? $drafts()->latest('created_at')->latest('id')->value('release'), false];
        }
        // It goes on from there. Put back as it was before, it is the earlier work again, for as long as it is that.
        $earlier = $drafts()->where(static fn (Builder $other) => $other->whereNull('release')->orWhere('release', '<>', $release))
            ->latest('created_at')->latest('id')->first();
        $old = $read($earlier);

        return [$current !== null && $old !== null && Lineage::old($tree, $old, $current) ? $earlier->release : $release, true];
    }
}
