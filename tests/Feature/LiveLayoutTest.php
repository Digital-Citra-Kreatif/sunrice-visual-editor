<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Sunrice\Admin\Actions\Media\TrashMedia;
use Sunrice\VisualEditor\Layout\ActiveLayout;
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
