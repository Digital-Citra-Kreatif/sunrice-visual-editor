<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Sunrice\Admin\Actions\Media\TrashMedia;
use Sunrice\Admin\Media\Media;
use Sunrice\Admin\Panel;
use Sunrice\VisualEditor\Layout\ActiveLayout;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;
use Workbench\App\Models\User;

/*
 * A page that is live stays live: whatever happens to the package, the CMS's
 * pictures or its texts afterwards.
 */

uses(WithStarterSite::class, WithEveryField::class);

function livePerson(string $email, string ...$permissions): User
{
    $user = createUser(email: $email);
    foreach ([Panel::ACCESS, 'cms.entries.view', 'sunrice.media.view', ...$permissions] as $permission) {
        $user->givePermissionTo(Permission::findOrCreate($permission, Access::guard()));
    }

    return $user;
}

/** @param array<string, mixed> $node */
function liveSection(array $node): array
{
    return $node + ['id' => (string) Str::uuid(), 'type' => 'hero', 'title' => '', 'caption' => '', 'field' => null, 'media' => null, 'spacing' => 'normal', 'children' => []];
}

beforeEach(function () {
    $this->setUpStarterSite();
    $this->setUpEveryField();
    Storage::fake('public');
    $this->designer = livePerson('designer@example.com', Access::DRAFT);
    $this->reviewer = livePerson('reviewer@example.com', Access::REVIEW);
    $this->publisher = livePerson('publisher@example.com', Access::PUBLISH);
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
            'designers' => [(string) $this->designer->id], 'reviewer' => (string) $this->reviewer->id,
            'publishers' => [(string) $this->publisher->id], 'verified_host' => 'localhost', 'renderer_version' => 'v1',
            'inline' => true, 'fields' => ['cover' => 'image', 'summary' => 'text', 'title' => 'text'], 'initial' => [],
        ],
    ]);
    $this->url = '/admin/visual-editor/layout';
    $this->epoch = null;
    $this->head = null;

    /** Through all three people; gives the release. */
    $this->publish = function (array ...$tree): array {
        $this->head = $this->actingAs($this->designer)->postJson($this->url.'/save', [
            'workspace' => 'main', 'base' => $this->head, 'operation' => (string) Str::uuid(), 'tree' => $tree,
        ])->assertOk()->json('revision.id');
        $this->postJson($this->url.'/review', ['revision' => $this->head])->assertOk();
        $link = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?revision='.$this->head)->assertOk()->json('url');
        $this->postJson($this->url.'/approve', ['revision' => $this->head, 'expected' => $this->epoch,
            'receipt' => $this->getJson($link)->assertOk()->json('approvalReceipt')])->assertOk();
        $result = $this->actingAs($this->publisher)->postJson($this->url.'/activate', ['target' => $this->head, 'expected' => $this->epoch, 'rollback' => false])->assertOk()->json();
        $this->epoch = $result['epoch'];

        return $result;
    };
    $this->restore = fn (?string $release) => $this->actingAs($this->publisher)->postJson($this->url.'/activate', ['target' => $release, 'expected' => $this->epoch, 'rollback' => true]);
    $this->page = function () {
        auth(Access::guard())->logout();

        return $this->get('/things/everything')->assertOk();
    };
    $this->live = fn (): array => $this->actingAs($this->publisher)->get($this->url)->assertOk()->viewData('page')['props']['release']['live'];
    $this->photo = fn (): array => liveSection(['type' => 'image', 'caption' => 'Under the photo', 'field' => 'cover', 'media' => $this->cover->id]);
    /** The CMS's own edit form: the request it sends, by someone who may only write entries. */
    $this->editEntry = function (array $data): void {
        $editor = livePerson('editor-'.Str::random(6).'@example.com', 'cms.entries.update', 'cms.entries.publish');
        $translation = $this->translation->fresh();
        $this->actingAs($editor)->from('/admin')->put('/admin/cms/entries/'.$translation->entry_id, [
            'locale' => $translation->locale, 'title' => $translation->draft_title, 'slug' => $translation->draft_slug ?? $translation->slug,
            'version' => $translation->version, 'data' => $data + $translation->draft_data, 'publish' => true,
        ])->assertSessionHasNoErrors()->assertRedirect();
    };
});

it('shows the new photo after the CMS edit form replaced it, and says so in the admin', function () {
    ($this->publish)(liveSection(['title' => 'Coastal seeds']), ($this->photo)());
    ($this->page)()->assertSee('Coastal seeds')->assertSee($this->cover->path, false);
    expect(($this->live)())->toBe(['state' => 'shown', 'notes' => []]);

    ($this->editEntry)(['cover' => $this->replacement->id]);

    expect($this->translation->fresh()->values()['cover']->id)->toBe($this->replacement->id);
    ($this->page)()->assertSee('Coastal seeds')->assertSee('Under the photo')->assertSee('media/new.jpg', false)
        ->assertSee('The new photo')->assertDontSee($this->cover->path, false)->assertDontSee('Original page');
    $live = ($this->live)();
    expect($live['state'])->toBe('shown')->and($live['notes'][0])->toContain('“cover” was replaced');
});

it('leaves out only the photo the CMS edit form removed', function () {
    ($this->publish)(liveSection(['title' => 'Coastal seeds']), ($this->photo)());
    ($this->editEntry)(['cover' => null]);

    ($this->page)()->assertSee('Coastal seeds')->assertDontSee('<img', false)->assertDontSee('Original page');
    expect(($this->live)()['state'])->toBe('partial');
});

it('changes nothing about a heading left empty on purpose', function () {
    ($this->publish)(liveSection(['caption' => 'No heading']));
    ($this->page)()->assertSee('<h1></h1>', false);
});

it('leaves out only a text that became empty', function (mixed $empty) {
    ($this->publish)(liveSection(['field' => 'summary', 'caption' => 'Stays here']), liveSection(['title' => 'Second section']));
    $data = ['summary' => $empty] + $this->translation->fresh()->data;
    DB::table('sunrice_entry_translations')->where('id', $this->translation->id)->update(['data' => json_encode($data)]);

    $html = ($this->page)()->assertSee('Stays here')->assertSee('Second section')->assertDontSee('Original page')->getContent();
    expect(preg_match('~<h1>\s*</h1>~', $html))->toBe(0)
        ->and(($this->live)())->toBe(['state' => 'partial', 'notes' => ['The text field “summary” is empty in the CMS, so the page is shown without it.']]);
})->with([[null], ['']]);

it('keeps showing and restoring a version after a package update changed the styles', function () {
    $first = ($this->publish)(liveSection(['title' => 'First version']))['release'];
    $css = DB::table('sve_layout_releases')->where('id', $first)->value('css');
    // What an update does: the package's styles and its version are no longer the ones it was published with.
    $old = '/* as it was */'.$css;
    DB::table('sve_layout_releases')->where('id', $first)->update(['css' => $old, 'css_digest' => hash('sha256', $old)]);
    config(['sunrice-visual-editor.layout.renderer_version' => 'v2']);

    ($this->page)()->assertSee('First version')->assertSee('/* as it was */', false)->assertDontSee('Original page');
    expect(($this->live)()['state'])->toBe('shown');
    // The admin shows it with the styles visitors get.
    $link = $this->getJson($this->url.'/preview-link?compact=1&release='.$first)->assertOk()->json('url');
    expect($this->getJson($link)->assertOk()->assertJsonPath('publishable', false)->assertJsonPath('approvalReceipt', null)->json('css'))->toBe($old);

    ($this->publish)(liveSection(['title' => 'Second version']));
    ($this->page)()->assertSee('Second version');
    $this->epoch = ($this->restore)($first)->assertOk()->json('epoch');
    ($this->page)()->assertSee('First version')->assertSee('/* as it was */', false);
});

it('shows a version as it was published when the installed package can’t draw its sections', function () {
    ($this->publish)(liveSection(['title' => 'From before', 'field' => 'title']));
    // A later package that no longer knows the section.
    $revision = DB::table('sve_layout_revisions')->where('id', $this->head);
    $revision->update(['schema_version' => 99]);
    ($this->page)()->assertSee('Everything')->assertDontSee('Original page');
    expect(($this->live)()['state'])->toBe('shown');

    ($this->editEntry)(['summary' => 'Not on this layout']);
    expect(($this->live)()['state'])->toBe('shown');
    DB::table('sunrice_entry_translations')->where('id', $this->translation->id)->update(['title' => 'Renamed']);
    ($this->page)()->assertSee('Everything')->assertDontSee('Original page');
    $live = ($this->live)();
    expect($live['state'])->toBe('outdated')->and($live['notes'][0])->toContain('Publish a new version');
});

it('draws a release from before snapshots with its own styles', function () {
    $release = ($this->publish)(liveSection(['title' => 'An old release']), ($this->photo)())['release'];
    DB::table('sve_layout_releases')->where('id', $release)->update(['html' => null, 'html_digest' => null, 'content' => null, 'renderer_version' => 'v0']);
    ($this->page)()->assertSee('An old release')->assertSee($this->cover->path, false);
    ($this->publish)(liveSection(['title' => 'Newer']));
    ($this->restore)($release)->assertOk();
    ($this->page)()->assertSee('An old release')->assertDontSee('Original page');
});

it('never prints markup or styles that were changed in the database', function () {
    $release = ($this->publish)(liveSection(['title' => 'Reviewed']))['release'];
    $row = DB::table('sve_layout_releases')->where('id', $release);
    $html = '<script>stolen()</script>';
    $row->update(['html' => $html, 'html_digest' => hash('sha256', $html)]);
    ($this->page)()->assertSee('Reviewed')->assertDontSee('stolen');
    $css = '</style><script>stolen()</script>';
    $row->update(['css' => $css, 'css_digest' => hash('sha256', $css)]);
    ($this->page)()->assertSee('Original page')->assertDontSee('stolen');
    expect(($this->live)()['state'])->toBe('original');
    ($this->restore)(null)->assertOk();
    $this->epoch = DB::table('sve_layout_active')->value('epoch');
    ($this->restore)($release)->assertConflict()->assertSee('damaged');
});

it('says why visitors get the original page, in the admin and once in the log', function () {
    ($this->publish)(liveSection(['title' => 'Reviewed']));
    Log::spy();
    config(['sunrice-cms.cache.pages' => true]);
    ($this->page)()->assertSee('Original page');
    ($this->page)();
    Log::shouldHaveReceived('warning')->once()->withArgs(fn (string $message, array $context): bool => str_contains($message, 'published layout')
        && $context['state'] === 'original' && str_contains($context['reason'], 'page cache') && $context['page'] === 'localhost/things/everything');
    $live = ($this->live)();
    expect($live['state'])->toBe('original')->and($live['notes'][0])->toContain('page cache');
    $release = DB::table('sve_layout_active')->value('release');
    $link = $this->getJson($this->url.'/preview-link?release='.$release)->assertOk()->json('url');
    $this->getJson($link)->assertConflict();
});

it('shows a published version’s preview only to those who may see it', function () {
    $first = ($this->publish)(liveSection(['title' => 'Earlier']))['release'];
    ($this->publish)(liveSection(['title' => 'Live now']));
    $live = DB::table('sve_layout_active')->value('release');
    $this->actingAs($this->designer)->getJson($this->url.'/preview-link?release='.$first)->assertNotFound();
    $link = $this->getJson($this->url.'/preview-link?release='.$live)->assertOk()->json('url');
    $this->getJson($link)->assertOk();
    $this->getJson(str_replace($live, $first, $link))->assertForbidden();
    $this->actingAs($this->publisher)->getJson($link)->assertNotFound();
    $this->getJson($this->url.'/preview-link?release='.$first)->assertOk();
    $this->getJson($this->url.'/preview-link?release=x')->assertNotFound();
});

it('opens a draft with the photo the field has now, so that it can be saved again', function () {
    ($this->publish)(($this->photo)());
    ($this->editEntry)(['cover' => $this->replacement->id]);
    $props = $this->actingAs($this->designer)->get($this->url)->assertOk()->viewData('page')['props'];
    expect($props['head']['tree'][0]['media'])->toBe($this->replacement->id);
    $this->postJson($this->url.'/save', ['workspace' => 'main', 'base' => $this->head, 'operation' => (string) Str::uuid(), 'tree' => $props['head']['tree']])->assertOk();
});

it('keeps a photo from the library out of the page while it is in the trash', function () {
    ($this->publish)(liveSection(['type' => 'image', 'caption' => 'Library', 'field' => '@media/'.$this->replacement->id, 'media' => $this->replacement->id]), liveSection(['title' => 'Stays']));
    app(TrashMedia::class)->handle($this->replacement);
    ($this->page)()->assertSee('Stays')->assertDontSee('<img', false)->assertDontSee('Original page');
    expect(($this->live)()['state'])->toBe('partial');
    app(TrashMedia::class)->restore($this->replacement->refresh());
    ($this->page)()->assertSee('media/new.jpg', false);
    expect(($this->live)()['state'])->toBe('shown');
});

it('says so when the CMS draws the page with another template', function () {
    ($this->publish)(liveSection(['title' => 'Reviewed']));
    expect(($this->live)()['state'])->toBe('shown');
    $own = $this->templates.'/collections/'.$this->everything->collection->handle;
    File::ensureDirectoryExists($own);
    file_put_contents($own.'/show.blade.php', '<body>{{ app(\\'.ActiveLayout::class.'::class)->render() ?? "Original page" }}</body>');
    ($this->page)()->assertSee('Original page')->assertDontSee('Reviewed');
    $live = ($this->live)();
    expect($live['state'])->toBe('original')->and($live['notes'][0])->toContain('another template');
});
