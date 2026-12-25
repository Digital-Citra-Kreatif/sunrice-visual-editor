<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Tests\Support;

use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Sunrice\Admin\Media\Media;
use Sunrice\Admin\Panel;
use Sunrice\VisualEditor\Layout\ActiveLayout;
use Sunrice\VisualEditor\Support\Access;
use Workbench\App\Models\User;

/** A page whose layout a designer, a reviewer and a publisher take live. With WithStarterSite and WithEveryField. */
trait WithPublishedLayout
{
    public function livePerson(string $email, string ...$permissions): User
    {
        $user = createUser(email: $email);
        foreach ([Panel::ACCESS, 'cms.entries.view', 'sunrice.media.view', ...$permissions] as $permission) {
            $user->givePermissionTo(Permission::findOrCreate($permission, Access::guard()));
        }

        return $user;
    }

    /** @param array<string, mixed> $node */
    public function liveSection(array $node): array
    {
        return $node + ['id' => (string) Str::uuid(), 'type' => 'hero', 'title' => '', 'caption' => '', 'field' => null, 'media' => null, 'spacing' => 'normal', 'children' => []];
    }

    public function setUpPublishedLayout(): void
    {
        $this->setUpStarterSite();
        $this->setUpEveryField();
        Storage::fake('public');
        $this->designer = $this->livePerson('designer@example.com', Access::DRAFT);
        $this->reviewer = $this->livePerson('reviewer@example.com', Access::REVIEW);
        $this->publisher = $this->livePerson('publisher@example.com', Access::PUBLISH);
        $this->second = $this->livePerson('second@example.com', Access::DRAFT);
        $this->translation = $this->everything->mainTranslation();
        $this->cover = $this->translation->values()['cover'];
        Storage::disk('public')->put($this->cover->path, 'x', 'public');
        $this->replacement = Media::query()->create(['disk' => 'public', 'path' => 'media/new.jpg', 'filename' => 'new.jpg',
            'mime_type' => 'image/jpeg', 'size' => 1, 'width' => 640, 'height' => 480, 'alt' => 'The new photo']);
        Storage::disk('public')->put('media/new.jpg', 'x', 'public');
        file_put_contents($this->templates.'/collections/show.blade.php', '<body>{{ app(\\'.ActiveLayout::class.'::class)->render() ?? "Original page" }}</body>');
        config([
            'sunrice-cms.cache.pages' => false,
            'sunrice-visual-editor.layout_activation' => true,
            'sunrice-visual-editor.layout' => [
                'site' => 'test-site', 'host' => 'localhost', 'path' => '/things/everything', 'template' => 'cms.collections.show',
                'locale' => $this->translation->locale, 'translation' => $this->translation->id,
                'designers' => [(string) $this->designer->id, (string) $this->second->id], 'reviewer' => (string) $this->reviewer->id,
                'publishers' => [(string) $this->publisher->id], 'verified_host' => 'localhost', 'renderer_version' => 'v1',
                'inline' => true, 'fields' => ['cover' => 'image', 'summary' => 'text', 'title' => 'text'], 'initial' => [],
            ],
        ]);
        $this->url = '/admin/visual-editor/layout';
        $this->epoch = null;
        $this->head = null;

        /** Through all three people; gives the release. */
        $this->publish = function (array ...$tree): array {
            $this->head = ($this->draft)($this->designer, $this->head, $tree)->assertOk()->json('revision.id');
            ($this->approve)($this->head);
            $result = ($this->activate)($this->head)->assertOk()->json();
            $this->epoch = $result['epoch'];

            return $result;
        };
        /** @param array<string, mixed> $more */
        $this->draft = fn (User $by, ?string $base, array $tree, array $more = []) => $this->actingAs($by)->postJson($this->url.'/save', $more + [
            'workspace' => 'main', 'base' => $base, 'operation' => (string) Str::uuid(), 'tree' => $tree,
        ]);
        $this->approve = function (string $revision): array {
            $this->postJson($this->url.'/review', ['revision' => $revision])->assertOk();
            $link = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?revision='.$revision)->assertOk()->json('url');
            $preview = $this->getJson($link)->assertOk()->json();
            $this->postJson($this->url.'/approve', ['revision' => $revision, 'expected' => $this->epoch, 'receipt' => $preview['approvalReceipt']])->assertOk();

            return $preview;
        };
        /** @param array<string, mixed> $more */
        $this->activate = fn (string $revision, array $more = []) => $this->actingAs($this->publisher)
            ->postJson($this->url.'/activate', $more + ['target' => $revision, 'expected' => $this->epoch, 'rollback' => false]);
        $this->props = fn (User $by, string $query = ''): array => $this->actingAs($by)->get($this->url.$query)->assertOk()->viewData('page')['props'];
        $this->restore = fn (?string $release) => $this->actingAs($this->publisher)->postJson($this->url.'/activate', ['target' => $release, 'expected' => $this->epoch, 'rollback' => true]);
        $this->page = function () {
            auth(Access::guard())->logout();

            return $this->get('/things/everything')->assertOk();
        };
        $this->live = fn (): array => $this->actingAs($this->publisher)->get($this->url)->assertOk()->viewData('page')['props']['release']['live'];
        $this->photo = fn (): array => $this->liveSection(['type' => 'image', 'caption' => 'Under the photo', 'field' => 'cover', 'media' => $this->cover->id]);
        /** The CMS's own edit form: the request it sends, by someone who may only write entries. */
        $this->editEntry = function (array $data): void {
            $editor = $this->livePerson('editor-'.Str::random(6).'@example.com', 'cms.entries.update', 'cms.entries.publish');
            $translation = $this->translation->fresh();
            $this->actingAs($editor)->from('/admin')->put('/admin/cms/entries/'.$translation->entry_id, [
                'locale' => $translation->locale, 'title' => $translation->draft_title, 'slug' => $translation->draft_slug ?? $translation->slug,
                'version' => $translation->version, 'data' => $data + $translation->draft_data, 'publish' => true,
            ])->assertSessionHasNoErrors()->assertRedirect();
        };
    }
}
