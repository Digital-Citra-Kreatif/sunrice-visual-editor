<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Sunrice\VisualEditor\Layout\Bindings;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\SectionRegistry;
use Sunrice\VisualEditor\Support\SunriceBridge;

final readonly class SaveLayoutDraft
{
    public function __construct(private SectionRegistry $registry, private LayoutRenderer $renderer) {}

    /** @return array<string, mixed> */
    public function handle(Scope $scope, Authenticatable $user, string $workspace, ?string $base, string $operation, mixed $input, ?string $expectedScope = null): array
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
        }
        $hasImage = false;
        array_walk_recursive($tree, static function ($value, $key) use (&$hasImage) {
            if ($key === 'type' && $value === 'image') {
                $hasImage = true;
            }
        });
        if (config('sunrice-visual-editor.layout.inline') === true && $hasImage) {
            abort_unless(SunriceBridge::mayPickMedia($user), 403);
        }
        $encoded = json_encode($tree, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        abort_if(strlen($encoded) > 262144, 413);
        $digest = hash('sha256', $encoded);
        $receipt = Revisions::all($scope)->where(['actor' => $actor, 'operation' => $operation])->first();
        if ($receipt !== null) {
            abort_unless($receipt->parent === $base && $receipt->workspace === $workspace && $receipt->digest === $digest, 409, 'This operation ID is already in use.');

            return ['revision' => Revisions::describe($receipt, $scope)];
        }
        $this->renderer->dependencies($tree, $published);

        return DB::transaction(function () use ($scope, $actor, $workspace, $base, $operation, $tree, $encoded, $digest): array {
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
                'digest' => $digest, 'tree' => $encoded, 'created_at' => $savedAt,
            ]);

            return ['revision' => ['id' => $id, 'parent' => $base, 'savedAt' => $savedAt, 'tree' => $tree]];
        }, 3);
    }
}
