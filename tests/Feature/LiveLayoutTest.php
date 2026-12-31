<?php

declare(strict_types=1);

use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Sunrice\Admin\Actions\Media\TrashMedia;
use Sunrice\Admin\Actions\Media\UploadMedia;
use Sunrice\Admin\Media\Jobs\GenerateImageSizes;
use Sunrice\Admin\Media\Media;
use Sunrice\VisualEditor\Actions\SaveLayoutDraft;
use Sunrice\VisualEditor\Layout\ActiveLayout;
use Sunrice\VisualEditor\Layout\LiveLayout;
use Sunrice\VisualEditor\Layout\Preflight;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Support\SunriceBridge;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

/*
 * A page that is live stays live: whatever happens to the package, the CMS's
 * pictures or its texts afterwards.
 */

pest()->group('databases');

uses(WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

beforeEach(fn () => $this->setUpPublishedLayout());

it('shows the new photo after the CMS edit form replaced it, and says so in the admin', function () {
    ($this->publish)($this->liveSection(['title' => 'Coastal seeds']), ($this->photo)());
    ($this->page)()->assertSee('Coastal seeds')->assertSee($this->cover->path, false);
    expect(($this->live)())->toBe(['state' => 'shown', 'notes' => []]);

    ($this->editEntry)(['cover' => $this->replacement->id]);

    expect($this->translation->fresh()->values()['cover']->id)->toBe($this->replacement->id);
    ($this->page)()->assertSee('Coastal seeds')->assertSee('Under the photo')->assertSee('media/new.jpg', false)
        ->assertSee('The new photo')->assertDontSee($this->cover->path, false)->assertDontSee('Original page');
    $live = ($this->live)();
    expect($live['state'])->toBe('shown')->and($live['notes'][0])->toContain('“cover” was replaced');
});

it('says how many photos would stay full size on a page published now, and lets it be published', function () {
    app()->detectEnvironment(fn (): string => 'local');
    config(['sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.import_release' => true, 'sunrice-visual-editor.layout.page_release' => true]);
    $this->withoutMiddleware(PreventRequestForgery::class);
    // The queue doesn't run: nothing makes copies.
    config(['sunrice-admin.media.queue' => true, 'cache.limiter' => 'file']);
    Queue::fake();
    [$wide, $tall, $small] = array_map(fn (array $size): Media => app(UploadMedia::class)->handle(UploadedFile::fake()->image($size[0].'.jpg', $size[1], $size[2])),
        [['wide', 2000, 900], ['tall', 1200, 1800], ['small', 60, 40]]);
    $part = fn (string $element, array $more): array => $more + ['element' => $element, 'paint' => [], 'id' => 'f5ed1700-'.substr((string) Str::uuid(), 9)] + $this->liveSection(['type' => 'fragment']);
    $photo = fn (Media $media, array $more = []): array => $part('img', $more + ['type' => 'image', 'field' => '@media/'.$media->id, 'media' => $media->id]);
    $tree = [['edition' => 2] + $part('div', ['children' => [
        // One a phone gets instead, one too small to have copies, and one that is there twice.
        $photo($wide, ['sources' => ['phone' => ['field' => '@media/'.$tall->id, 'id' => $tall->id]]]), $photo($small), $photo($wide),
    ]])];
    $revision = ($this->draft)($this->designer, null, $tree, ['workspace' => 'f5ed1700-'.substr((string) Str::uuid(), 9)])->assertOk()->json('revision.id');
    $uncopied = fn (): int => $this->actingAs($this->publisher)->getJson($this->getJson($this->url.'/preview-link?compact=1&revision='.$revision)->assertOk()->json('url'))->assertOk()->json('uncopied');
    $approve = function () use ($revision): void {
        $this->actingAs($this->designer);
        ($this->approve)($revision);
    };
    $approve();
    expect($uncopied())->toBe(2);
    (new GenerateImageSizes($tall->id))->handle();
    expect($uncopied())->toBe(1);
    // Settings are read as the media library reads them.
    $settings = config('sunrice-admin.media');
    foreach ([[['max_pixels' => 1000], 0], [['max_pixels' => null], 1], [['image_sizes' => ['Large' => [800, null, 'fit']]], 0], [['image_sizes' => ['thumbnail' => [300, 300, 'crop']]], 0],
        [['image_sizes' => ['low' => [null, 600]]], 1], [['image_sizes' => ['low' => [null, 900]]], 0], [['image_sizes' => ['wide' => [800, null, 'crop']]], 1]] as [$change, $count]) {
        config(['sunrice-admin.media' => $change + $settings]);
        expect($uncopied())->toBe($count);
    }
    config(['sunrice-admin.media' => $settings]);

    // The copies are part of what is approved.
    ($this->activate)($revision)->assertConflict();
    $approve();
    ($this->activate)($revision)->assertOk();
    $before = ($this->page)()->assertSee($wide->path, false)->getContent();
    // What is published stays as it is.
    (new GenerateImageSizes($wide->id))->handle();
    expect(($this->page)()->getContent())->toBe($before)->and($uncopied())->toBe(0);
    app()->detectEnvironment(fn (): string => 'testing');
});

it('refuses a page with frames of two editions, and leaves what is there as it is', function () {
    app()->detectEnvironment(fn (): string => 'local');
    config(['sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.import_release' => true, 'sunrice-visual-editor.layout.page_release' => true, 'cache.limiter' => 'file']);
    $this->withoutMiddleware(PreventRequestForgery::class);
    $part = fn (string $element, array $more): array => $more + ['element' => $element, 'paint' => [], 'id' => 'f5ed1700-'.substr((string) Str::uuid(), 9)] + $this->liveSection(['type' => 'fragment']);
    $frame = fn (?int $edition, string $text): array => ($edition ? ['edition' => $edition] : []) + $part('div', ['children' => [$part('p', ['caption' => $text])]]);
    $workspace = 'f5ed1700-'.substr((string) Str::uuid(), 9);
    $save = fn (array $tree, ?string $base = null) => ($this->draft)($this->designer, $base, $tree, ['workspace' => $workspace]);
    $publish = function (string $revision): string {
        $this->actingAs($this->designer);
        ($this->approve)($revision);

        $result = ($this->activate)($revision);
        $this->epoch = $result->assertOk()->json('epoch');

        return $result->json('release');
    };

    // Sent by hand: no screen makes such a page.
    foreach ([[3, 2], [2, 3], [3, null, 2]] as $editions) {
        $save(array_map(fn (?int $edition): array => $frame($edition, 'Text'), $editions))->assertUnprocessable()->assertJsonPath('message', SaveLayoutDraft::mixed());
    }
    // More frames of one edition are fine, and one from before there were editions beside them.
    $older = $save([$frame(2, 'Second edition'), $frame(null, 'Before editions'), $frame(2, 'Once more')])->assertOk()->json('revision');
    $first = $publish($older['id']);
    $page = ($this->page)()->assertSee('Second edition')->assertSee('Before editions')->getContent();
    $newer = $save([$frame(3, 'Third edition')], $older['id'])->assertOk()->json('revision');
    $publish($newer['id']);
    ($this->page)()->assertSee('Third edition');
    // The older one comes back to the byte, and its draft still opens and saves.
    ($this->restore)($first)->assertOk();
    expect(($this->page)()->getContent())->toBe($page);
    $this->actingAs($this->designer);
    $back = $save($older['tree'], $newer['id'])->assertOk()->json('revision.id');

    // One from before this was refused still opens, but is never published.
    $mixed = json_encode([$newer['tree'][0], $frame(2, 'Over it')]);
    DB::table('sve_layout_revisions')->where('id', $back)->update(['tree' => $mixed, 'digest' => hash('sha256', $mixed)]);
    $this->getJson($this->getJson($this->url.'/preview-link?compact=1&revision='.$back)->assertOk()->json('url'))->assertOk()->assertJsonPath('publishable', false);
    $this->postJson($this->url.'/review', ['revision' => $back])->assertUnprocessable()->assertJsonPath('message', SaveLayoutDraft::mixed());
    // One that was published by hand before stays as visitors know it.
    $live = DB::table('sve_layout_revisions')->where('id', $older['id']);
    $before = $live->first(['tree', 'digest']);
    $live->update(['tree' => $mixed, 'digest' => hash('sha256', $mixed)]);
    expect(($this->page)()->getContent())->toBe($page);
    $live->update((array) $before);
    $this->actingAs($this->designer);
    // It is left by going back to a version from before.
    $save($older['tree'], $back)->assertOk();

    // The import says it before a draft is made.
    $this->call('POST', $this->url.'/import', [], [], [], ['CONTENT_TYPE' => 'text/plain', 'HTTP_ACCEPT' => 'application/json'], '<div data-edition="3"><p>One</p></div><div data-edition="2"><p>Two</p></div>')
        ->assertUnprocessable()->assertJsonPath('message', SaveLayoutDraft::mixed());
    app()->detectEnvironment(fn (): string => 'testing');
});

it('leaves out only the photo the CMS edit form removed', function () {
    ($this->publish)($this->liveSection(['title' => 'Coastal seeds']), ($this->photo)());
    ($this->editEntry)(['cover' => null]);

    ($this->page)()->assertSee('Coastal seeds')->assertDontSee('<img', false)->assertDontSee('Original page');
    expect(($this->live)()['state'])->toBe('partial');
});

it('changes nothing about a heading left empty on purpose', function () {
    ($this->publish)($this->liveSection(['caption' => 'No heading']));
    ($this->page)()->assertSee('<h1></h1>', false);
});

it('leaves out only a text that became empty', function (mixed $empty) {
    ($this->publish)($this->liveSection(['field' => 'summary', 'caption' => 'Stays here']), $this->liveSection(['title' => 'Second section']));
    $data = ['summary' => $empty] + $this->translation->fresh()->data;
    DB::table('sunrice_entry_translations')->where('id', $this->translation->id)->update(['data' => json_encode($data)]);

    $html = ($this->page)()->assertSee('Stays here')->assertSee('Second section')->assertDontSee('Original page')->getContent();
    expect(preg_match('~<h1>\s*</h1>~', $html))->toBe(0)
        ->and(($this->live)())->toBe(['state' => 'partial', 'notes' => ['The text field “summary” is empty in the CMS, so the page is shown without it.']]);
})->with([[null], ['']]);

it('keeps showing and restoring a version after a package update changed the styles', function () {
    $first = ($this->publish)($this->liveSection(['title' => 'First version']))['release'];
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

    ($this->publish)($this->liveSection(['title' => 'Second version']));
    ($this->page)()->assertSee('Second version');
    $this->epoch = ($this->restore)($first)->assertOk()->json('epoch');
    ($this->page)()->assertSee('First version')->assertSee('/* as it was */', false);
});

it('shows a version as it was published when the installed package can’t draw its sections', function () {
    ($this->publish)($this->liveSection(['title' => 'From before', 'field' => 'title']));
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
    $release = ($this->publish)($this->liveSection(['title' => 'An old release']), ($this->photo)())['release'];
    DB::table('sve_layout_releases')->where('id', $release)->update(['html' => null, 'html_digest' => null, 'content' => null, 'renderer_version' => 'v0']);
    ($this->page)()->assertSee('An old release')->assertSee($this->cover->path, false);
    ($this->publish)($this->liveSection(['title' => 'Newer']));
    ($this->restore)($release)->assertOk();
    ($this->page)()->assertSee('An old release')->assertDontSee('Original page');
});

it('never prints markup or styles that were changed in the database', function () {
    $release = ($this->publish)($this->liveSection(['title' => 'Reviewed']))['release'];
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
    ($this->publish)($this->liveSection(['title' => 'Reviewed']));
    Log::spy();
    config(['sunrice-visual-editor.layout.verified_host' => 'elsewhere.test']);
    ($this->page)()->assertSee('Original page');
    ($this->page)();
    Log::shouldHaveReceived('warning')->once()->withArgs(fn (string $message, array $context): bool => str_contains($message, 'published layout')
        && $context['state'] === 'original' && str_contains($context['reason'], 'address') && $context['page'] === 'localhost/things/everything');
    $live = ($this->live)();
    expect($live['state'])->toBe('original')->and($live['notes'][0])->toContain('address');
    $release = DB::table('sve_layout_active')->value('release');
    $link = $this->getJson($this->url.'/preview-link?release='.$release)->assertOk()->json('url');
    $this->getJson($link)->assertConflict();
});

it('shows a published version’s preview only to those who may see it', function () {
    $first = ($this->publish)($this->liveSection(['title' => 'Earlier']))['release'];
    ($this->publish)($this->liveSection(['title' => 'Live now']));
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
    ($this->publish)($this->liveSection(['type' => 'image', 'caption' => 'Library', 'field' => '@media/'.$this->replacement->id, 'media' => $this->replacement->id]), $this->liveSection(['title' => 'Stays']));
    app(TrashMedia::class)->handle($this->replacement);
    ($this->page)()->assertSee('Stays')->assertDontSee('<img', false)->assertDontSee('Original page');
    expect(($this->live)()['state'])->toBe('partial');
    app(TrashMedia::class)->restore($this->replacement->refresh());
    ($this->page)()->assertSee('media/new.jpg', false);
    expect(($this->live)()['state'])->toBe('shown');
});

it('goes back to a version whose picture was deleted, and names the picture', function () {
    $photo = ['type' => 'image', 'field' => '@media/'.$this->replacement->id, 'media' => $this->replacement->id];
    $first = ($this->publish)($this->liveSection(['title' => 'With a photo']), $this->liveSection($photo))['release'];
    ($this->publish)($this->liveSection(['title' => 'Without']));
    $this->replacement->forceDelete();

    // Before they choose it, and after.
    $link = $this->actingAs($this->publisher)->getJson($this->url.'/preview-link?compact=1&release='.$first)->assertOk()->json('url');
    $missing = 'The picture “new.jpg” (The new photo) is no longer in the media library';
    expect($this->getJson($link)->assertOk()->json('notes.0'))->toContain($missing);
    ($this->restore)($first)->assertOk();
    ($this->page)()->assertSee('With a photo')->assertDontSee('<img', false)->assertDontSee('Original page');
    $live = ($this->live)();
    expect($live['state'])->toBe('partial')->and($live['notes'][0])->toContain($missing);
});

it('tells a picture whose file is missing from one that was deleted, and prints any name', function () {
    $path = 'media/2026/12/a1b2c3d4e5-beach.jpg';
    Storage::disk('public')->put($path, Storage::disk('public')->get($this->replacement->path));
    $this->replacement->update(['path' => $path, 'alt' => "At <fg=brand>sea</>\e[2J\nand land"]);
    ($this->publish)($this->liveSection(['type' => 'image', 'field' => '@media/'.$this->replacement->id, 'media' => $this->replacement->id]), $this->liveSection(['title' => 'Under it']));

    Storage::disk('public')->delete($path);
    expect(($this->live)()['notes'][0])->toStartWith('The picture “beach.jpg” (At <fg=brand>sea</> [2J and land) is in the media library, but its file is missing')->not->toContain('trash');
    $this->replacement->forceDelete();
    expect(($this->live)()['notes'][0])->toStartWith('The picture “beach.jpg”')->toContain('no longer in the media library');
    Artisan::call('visual-editor:status');
    expect(Artisan::output())->toContain('At <fg=brand>sea</>')->not->toContain("\e");
    // Nor is it kept quiet when the version can only be shown as it was published.
    DB::table('sve_layout_revisions')->where('id', $this->head)->update(['schema_version' => 99]);
    $live = ($this->live)();
    expect($live['state'])->toBe('outdated')->and($live['notes'][1])->toStartWith('The picture “beach.jpg”')->toContain('is missing');
});

it('names a missing picture of a page field on a version that can’t be drawn again, and shows the page when it can’t look', function () {
    ($this->publish)($this->liveSection(['title' => 'Coastal seeds']), ($this->photo)());
    DB::table('sve_layout_revisions')->where('id', $this->head)->update(['schema_version' => 99]);
    $this->cover->forceDelete();
    $live = ($this->live)();
    expect($live['state'])->toBe('outdated')->and($live['notes'][1])->toStartWith('The picture “')->toContain('is missing');

    // The media library can't be read, while a visitor asks for the page.
    $scope = Scope::all(Preflight::request())[0];
    [$release, $fields, $away, $asked] = [Releases::selected($scope), SunriceBridge::visitorLayoutFields($scope), true, false];
    DB::listen(function (QueryExecuted $query) use (&$away, &$asked): void {
        if ($away && str_contains($query->sql, 'media')) {
            $asked = true;
            throw new RuntimeException('The media library can’t be read.');
        }
    });
    $drawn = app(LiveLayout::class)->of($scope, $release, $fields);
    $away = false;
    expect($asked)->toBeTrue();
    expect($drawn['state'])->toBe('outdated')->and($drawn['notes'])->toHaveCount(1)->and($drawn['html'])->toContain('Coastal seeds');
});

it('names the pages an update of the package could change, and leaves them as they are', function (Closure $lose, string $says) {
    config(['app.previous_keys' => []]);
    ($this->publish)($this->liveSection(['title' => 'Coastal seeds']));
    $status = function (): array {
        $code = Artisan::call('visual-editor:status', ['--json' => true]);

        return [$code, json_decode(Artisan::output(), true, flags: JSON_THROW_ON_ERROR)['pages'][0]];
    };
    expect($status()[1]['notes'])->toBe([]);
    $before = ($this->page)()->getContent();
    $lose();
    [$code, $page] = $status();
    expect($code)->toBe(0)->and($page['state'])->toBe('shown')->and($page['notes'][0])->toContain($says)
        ->and(($this->page)()->getContent())->toBe($before);
})->with([
    'published before copies were kept' => [fn () => DB::table('sve_layout_releases')->update(['html' => null, 'html_digest' => null, 'content' => null]), 'Publish a new version of the page to keep its look'],
    'another APP_KEY' => [fn () => DB::table('sve_layout_releases')->update(['html_digest' => str_repeat('0', 64)]), 'APP_PREVIOUS_KEYS'],
]);

it('calls the page by its title', function () {
    expect(($this->props)($this->publisher)['title'])->toBe('Everything');
});

it('says so when the CMS draws the page with another template', function () {
    ($this->publish)($this->liveSection(['title' => 'Reviewed']));
    expect(($this->live)()['state'])->toBe('shown');
    $own = $this->templates.'/collections/'.$this->everything->collection->handle;
    File::ensureDirectoryExists($own);
    file_put_contents($own.'/show.blade.php', '<body>{{ app(\\'.ActiveLayout::class.'::class)->render() ?? "Original page" }}</body>');
    ($this->page)()->assertSee('Original page')->assertDontSee('Reviewed');
    $live = ($this->live)();
    expect($live['state'])->toBe('original')->and($live['notes'][0])->toContain('another template');
});
