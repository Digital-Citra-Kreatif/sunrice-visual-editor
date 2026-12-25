<?php

declare(strict_types=1);

use Illuminate\Database\DeadlockException;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Sunrice\Admin\Actions\Media\UploadMedia;
use Sunrice\Admin\Media\Media;
use Sunrice\VisualEditor\Actions\SaveLayoutDraft;
use Sunrice\VisualEditor\Layout\FragmentImport;
use Sunrice\VisualEditor\Layout\LayoutFile;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPageCache;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

/*
 * Published work goes from one copy of the site to another in a signed file.
 * There it is a draft like any other: reviewed and published again.
 */

pest()->group('databases');

uses(WithPageCache::class, WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

beforeEach(function () {
    $this->setUpPublishedLayout();
    config(['cache.limiter' => 'file', 'app.debug' => false, 'sunrice-visual-editor.layout_transfer_key' => str_repeat('k', 32)]);
    $this->withoutMiddleware(PreventRequestForgery::class);
    $this->dir = sys_get_temp_dir().'/sve-transfer-'.Str::random(8);
    File::makeDirectory($this->dir);
    $this->file = $this->dir.'/page.layout';
    $this->png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
    File::put($this->dir.'/logo.png', $this->png);
    $this->photo = app(UploadMedia::class)->handle(new UploadedFile($this->dir.'/logo.png', 'logo.png', null, null, true), ['alt' => 'Our logo']);

    $id = static fn (): string => 'f5ed1700-'.substr((string) Str::uuid(), 9);
    $part = fn (string $element, array $more): array => $more + ['element' => $element, 'paint' => [], 'id' => $id()] + $this->liveSection(['type' => 'fragment']);
    $this->imported = [$part('section', ['children' => [
        $part('h1', ['title' => 'Imported <b>page</b>']),
        $part('img', ['type' => 'image', 'field' => '@media/'.$this->photo->id, 'media' => $this->photo->id, 'alt' => 'The logo, large']),
        $part('img', ['type' => 'image', 'field' => 'cover', 'media' => $this->cover->id, 'alt' => 'Written for the cover']),
        $part('a', ['type' => 'cta', 'version' => 2, 'label' => 'Visit us', 'href' => '/visit']),
    ]])];

    /** Publishes on the copy the page is made on, and writes the file there. */
    $this->export = function (array $tree, string $workspace = 'main'): string {
        app()->detectEnvironment(fn (): string => 'local');
        config(['sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.import_release' => true, 'sunrice-visual-editor.layout.page_release' => true]);
        $revision = ($this->draft)($this->designer, null, $tree, ['workspace' => $workspace])->assertOk()->json('revision.id');
        ($this->approve)($revision);
        ($this->activate)($revision)->assertOk();
        $code = Artisan::call('visual-editor:export-layout', ['page' => 'things/everything', 'file' => $this->file]);

        return $code === 0 ? '' : Artisan::output();
    };
    /** The live site: nothing of the layout, other IDs in its library, and no importing. */
    $this->live = function (array $config = []): void {
        foreach (['heads', 'revisions', 'reviews', 'approvals', 'releases', 'active', 'audit'] as $table) {
            DB::table('sve_layout_'.$table)->delete();
        }
        Storage::disk('public')->delete($this->photo->path);
        Media::query()->whereKey($this->photo->id)->toBase()->delete();
        $this->epoch = $this->head = null;
        app()->detectEnvironment(fn (): string => 'production');
        config($config + ['app.url' => 'https://localhost', 'cache.stores.shared' => ['driver' => 'file', 'path' => $this->dir.'/cache'], 'sunrice-cms.cache.store' => 'shared', 'sunrice-visual-editor.layout_production' => true, 'sunrice-visual-editor.layout_receive' => true,
            'sunrice-visual-editor.layout.library' => false, 'sunrice-visual-editor.layout.import' => false, 'sunrice-visual-editor.layout.import_release' => false, 'sunrice-visual-editor.layout.page_release' => false]);
    };
    $this->receive = function (?string $designer = null): array {
        $code = Artisan::call('visual-editor:receive-layout', ['file' => $this->file, '--designer' => $designer ?? (string) $this->designer->id]);

        return [$code, preg_replace('/\s+/', ' ', Artisan::output())];
    };
    $this->workspace = 'f5ed1700-'.substr((string) Str::uuid(), 9);
});

afterEach(function () {
    File::deleteDirectory($this->dir);
    app()->detectEnvironment(fn (): string => 'testing');
});

it('takes an imported page to a live site, where it is reviewed and published again', function () {
    expect(($this->export)($this->imported, $this->workspace))->toBe('')
        ->and(fileperms($this->file) & 0777)->toBe(0600);
    ($this->live)();
    [$code, $says] = ($this->receive)();
    // Which version it is, so that an old file is not taken for the newest.
    expect($says)->toContain('published on the other site on '.now()->format('j F Y'))->toContain('sent it for review, with 1 new pictures')->and($code)->toBe(0);
    ($this->page)()->assertSee('Original page');

    $revision = DB::table('sve_layout_revisions')->sole();
    $new = Media::query()->where('filename', 'logo.png')->sole();
    expect($new->id)->not->toBe($this->photo->id)->and($new->alt)->toBe('Our logo')->and($revision->tree)->toContain('"media":'.$new->id);
    ($this->activate)($revision->id)->assertConflict();
    $this->actingAs($this->designer);
    ($this->approve)($revision->id);
    ($this->activate)($revision->id)->assertOk();
    ($this->page)()->assertSee('Imported <b>page</b>')->assertSee('The logo, large')->assertSee('Written for the cover')->assertSee($new->url(), false)->assertSee('href="/visit"', false)
        ->assertDontSee('Original page');
    expect(FragmentImport::enabled(request()))->toBeFalse()
        ->and(DB::table('sve_layout_audit')->orderBy('id')->pluck('action')->all())->toBe(['receive', 'approve', 'activate']);

    // It is looked at here, and changed where it was made.
    $props = ($this->props)($this->designer, '?copy='.$revision->workspace);
    expect($props['editable'])->toBeFalse()->and($props['received'])->toBeTrue()->and($props['inline'])->toBeNull()->and($props['head']['id'])->toBe($revision->id);
    ($this->draft)($this->designer, $revision->id, json_decode($revision->tree, true), ['workspace' => $revision->workspace])->assertForbidden();
    expect(($this->props)($this->designer))->toMatchArray(['editable' => true, 'received' => false]);
});

it('receives a file once', function () {
    ($this->export)($this->imported, $this->workspace);
    ($this->live)();
    ($this->receive)();
    [$code, $says] = ($this->receive)();
    expect($says)->toContain('received before')->and($code)->toBe(0)
        ->and(DB::table('sve_layout_revisions')->count())->toBe(1)->and(Media::query()->where('filename', 'logo.png')->count())->toBe(1);
});

it('takes a page of sections too, with a picture the library already has', function () {
    $image = $this->liveSection(['type' => 'image', 'field' => '@media/'.$this->photo->id, 'media' => $this->photo->id]);
    expect(($this->export)([$this->liveSection(['title' => 'Kebun — 花']), $image]))->toBe('');
    ($this->live)(['sunrice-visual-editor.layout_receive' => false]);
    $there = app(UploadMedia::class)->handle(new UploadedFile($this->dir.'/logo.png', 'other-name.png', null, null, true));
    [$code, $says] = ($this->receive)();
    expect($says)->toContain('with 0 new pictures')->and($code)->toBe(0);
    $revision = DB::table('sve_layout_revisions')->sole();
    expect(json_decode($revision->tree, true)[1]['media'])->toBe($there->id);
    // Sections are worked on in production as well.
    expect(($this->props)($this->designer, '?copy='.$revision->workspace)['editable'])->toBeTrue();
    ($this->approve)($revision->id);
    ($this->activate)($revision->id)->assertOk();
    ($this->page)()->assertSee('Kebun — 花');
});

it('shows the picture this site has in the page’s own field, and drops what was written about the other', function () {
    ($this->export)($this->imported, $this->workspace);
    ($this->live)();
    Storage::disk('public')->put($this->cover->path, 'another picture', 'public');
    // Under the same ID, as happens between two sites.
    [$code, $says] = ($this->receive)();
    expect($code)->toBe(0)->and($says)->toContain('The picture in “cover” is another one on this site');
    expect(DB::table('sve_layout_revisions')->sole()->tree)->toContain('The logo, large')->toContain('"media":'.$this->cover->id)->not->toContain('Written for the cover');
});

it('leaves behind what was written about a picture that was replaced since', function () {
    $image = $this->liveSection(['type' => 'image', 'field' => 'cover', 'media' => $this->cover->id, 'alt' => 'Written for the cover']);
    ($this->export)([$image]);
    File::delete($this->file);
    ($this->editEntry)(['cover' => $this->replacement->id]);
    expect(Artisan::call('visual-editor:export-layout', ['page' => '/things/everything', 'file' => $this->file]))->toBe(0);
    // The other site has the replacement too: the same picture, under the same description.
    ($this->live)();
    [$code, $says] = ($this->receive)();
    expect($code)->toBe(0)->and($says)->not->toContain('is another one on this site')
        ->and(DB::table('sve_layout_revisions')->sole()->tree)->toContain('"media":'.$this->replacement->id)->not->toContain('Written for the cover');
});

it('keeps the description visitors got of a library picture', function (?string $here, string $there, bool $kept, bool $inline = true) {
    $this->photo->forceFill(['translations' => ['en' => ['alt' => $there]]])->save();
    $image = $this->liveSection(['type' => 'image', 'field' => '@media/'.$this->photo->id, 'media' => $this->photo->id]);
    $own = $this->liveSection(['type' => 'image', 'field' => '@media/'.$this->photo->id, 'media' => $this->photo->id, 'alt' => 'Written here']);
    expect(($this->export)($inline ? [$image, $own] : [$image]))->toBe('');
    ($this->live)(['sunrice-visual-editor.layout.inline' => $inline]);
    $here === null || app(UploadMedia::class)->handle(new UploadedFile($this->dir.'/logo.png', 'logo.png', null, null, true), ['alt' => $here]);
    [$code, $says] = ($this->receive)();
    $tree = json_decode(DB::table('sve_layout_revisions')->sole()->tree, true);
    expect($code)->toBe(0)->and($tree[0]['alt'] ?? null)->toBe($kept ? $there : null)->and($tree[1]['alt'] ?? null)->toBe($inline ? 'Written here' : null)
        // The library keeps its own language apart from the page's.
        ->and(Media::query()->where('filename', 'logo.png')->sole()->alt)->toBe($here ?? 'Our logo');
    expect(str_contains($says, 'can’t keep the one it came with'))->toBe(mb_strlen($there) > 300 || ! $inline);
})->with([
    'a new picture' => [null, 'The logo in this language', true],
    'one described otherwise here' => ['Something else', 'The logo in this language', true],
    'one described the same' => ['The logo in this language', 'The logo in this language', false],
    'one too long for a layout' => ['Something else', str_repeat('long ', 80).'.', false],
    'a site without inline editing' => ['Something else', 'The logo in this language', false, false],
]);

it('says so when a file would undo work that was published on this site', function () {
    ($this->export)([$this->liveSection(['title' => 'From staging'])]);
    ($this->live)();
    ($this->publish)($this->liveSection(['title' => 'Local fix']));
    [$code, $says] = ($this->receive)();
    expect($code)->toBe(0)->and($says)->toContain('was changed on this site');
    $revision = DB::table('sve_layout_audit')->where('action', 'receive')->value('revision');
    $this->actingAs($this->designer);
    expect(($this->approve)($revision)['overtakes'])->not->toBeNull();
    ($this->activate)($revision)->assertConflict()->assertSee('newer than the start of this version');
});

it('replaces the version it sent before without a warning', function () {
    ($this->export)([$this->liveSection(['title' => 'From staging'])]);
    ($this->live)();
    ($this->receive)();
    $first = DB::table('sve_layout_audit')->where('action', 'receive')->value('revision');
    $this->actingAs($this->designer);
    ($this->approve)($first);
    $this->epoch = ($this->activate)($first)->assertOk()->json('epoch');
    // As a second file, with other words.
    LayoutFile::read($this->file, function (array $layout) use (&$next): void {
        $next = $layout;
    });
    $next['release'] = (string) Str::uuid();
    $next['tree'][0]['title'] = 'The next version';
    File::delete($this->file);
    LayoutFile::write($this->file, $next, fn (): string => '');
    [$code, $says] = ($this->receive)();
    expect($code)->toBe(0)->and($says)->not->toContain('was changed on this site');
    $second = DB::table('sve_layout_audit')->where('action', 'receive')->latest('id')->value('revision');
    $this->actingAs($this->designer);
    expect($second)->not->toBe($first)->and(($this->approve)($second)['overtakes'])->toBeNull();
    ($this->activate)($second)->assertOk();
});

it('receives a release that was exported again', function () {
    ($this->export)($this->imported, $this->workspace);
    $second = $this->dir.'/second.layout';
    $this->photo->forceFill(['alt' => 'Said better'])->save();
    Artisan::call('visual-editor:export-layout', ['page' => '/things/everything', 'file' => $second]);
    ($this->live)();
    ($this->receive)();
    $this->file = $second;
    [$code, $says] = ($this->receive)();
    expect($says)->toContain('sent it for review')->and($code)->toBe(0)->and(DB::table('sve_layout_heads')->count())->toBe(2);
});

it('names the picture the media library refuses', function () {
    ($this->export)($this->imported, $this->workspace);
    ($this->live)();
    config(['sunrice-admin.media.max_upload_kb' => 0]);
    [$code, $says] = ($this->receive)();
    expect($code)->toBe(1)->and($says)->toContain('The picture logo.png was refused')->and(DB::table('sve_layout_revisions')->count())->toBe(0);
});

it('receives more versions than a person may keep copies, and leaves room for their own', function () {
    ($this->export)([$this->liveSection(['title' => 'Kebun'])]);
    ($this->live)();
    $scope = Scope::all(request())[0];
    $head = fn (): array => ['scope' => $scope->key(), 'actor' => Scope::actor($this->designer), 'workspace' => (string) Str::uuid()];
    DB::table('sve_layout_heads')->insert(array_map($head, range(1, SaveLayoutDraft::COPIES - 1)));
    [$code, $says] = ($this->receive)();
    expect($says)->toContain('sent it for review')->and($code)->toBe(0);
    // The received one is not counted: one more of their own fits, and no other.
    $tree = [$this->liveSection(['title' => 'Mine'])];
    ($this->draft)($this->designer, null, $tree, ['workspace' => (string) Str::uuid()])->assertOk();
    ($this->draft)($this->designer, null, $tree, ['workspace' => (string) Str::uuid()])->assertConflict();
});

it('says so when pictures of a version it has were removed since', function () {
    ($this->export)($this->imported, $this->workspace);
    ($this->live)();
    ($this->receive)();
    Media::query()->where('filename', 'logo.png')->sole()->delete();
    [$code, $says] = ($this->receive)();
    expect($says)->toContain('received before, but 1 of its pictures were removed')->and($code)->toBe(1);
});

it('tells who has an older draft that a received page is not worked on here', function () {
    ($this->export)($this->imported, $this->workspace);
    ($this->live)();
    ($this->draft)($this->designer, null, [$this->liveSection(['title' => 'Mine'])])->assertOk();
    ($this->receive)();
    $revision = DB::table('sve_layout_audit')->where('action', 'receive')->value('revision');
    ($this->approve)($revision);
    ($this->activate)($revision)->assertOk();
    expect(($this->props)($this->designer)['newer'])->toMatchArray(['here' => false, 'url' => null]);
});

it('shows nothing of the layout when the database gives an error', function (Closure $error) {
    ($this->export)($this->imported, $this->workspace);
    ($this->live)();
    DB::listen(function ($query) use ($error): void {
        if (str_starts_with($query->sql, 'insert') && str_contains($query->sql, 'sve_layout_revisions')) {
            throw $error();
        }
    });
    [$code, $says] = ($this->receive)();
    expect($code)->toBe(1)->and($says)->toContain('The database gave an error')->toContain('Try again in a moment')->not->toContain('Imported')
        ->and(DB::table('sve_layout_revisions')->count())->toBe(0);
})->with([
    'refused' => [fn () => new QueryException('x', 'insert … Imported page', [], new PDOException('No such column'))],
    'busy' => [fn () => new DeadlockException('database is locked (SQL: insert … Imported page)')],
]);

it('accepts a font file that is a link, as visitors get it', function () {
    $face = ['family' => 'brand', 'weight' => '400', 'sha256' => hash('sha256', 'linked font')];
    File::ensureDirectoryExists(public_path('sve-fonts'));
    File::put($this->dir.'/font', 'linked font');
    symlink($this->dir.'/font', $font = public_path('sve-fonts/'.$face['sha256'].'.woff2'));
    try {
        config(['sunrice-visual-editor.layout.fonts' => [$face]]);
        $this->imported[0] = ['element' => 'div', 'fonts' => 'brand'] + $this->imported[0];
        expect(($this->export)($this->imported, $this->workspace))->toBe('');
        ($this->live)();
        [$code, $says] = ($this->receive)();
        expect($says)->toContain('sent it for review')->and($code)->toBe(0);
    } finally {
        File::delete($font);
    }
});

it('asks for the font itself, not for its file under another name', function (array $there, bool $accepted) {
    $face = ['family' => 'brand', 'weight' => '400', 'sha256' => hash('sha256', 'font')];
    File::ensureDirectoryExists(public_path('sve-fonts'));
    File::put($font = public_path('sve-fonts/'.$face['sha256'].'.woff2'), 'font');
    try {
        config(['sunrice-visual-editor.layout.fonts' => [$face]]);
        $this->imported[0] = ['element' => 'div', 'fonts' => 'brand'] + $this->imported[0];
        expect(($this->export)($this->imported, $this->workspace))->toBe('');
        ($this->live)(['sunrice-visual-editor.layout.fonts' => [$there + $face]]);
        [$code, $says] = ($this->receive)();
        expect($code)->toBe($accepted ? 0 : 1);
        $accepted || expect($says)->toContain('The font “brand” (400) is missing on this site');
    } finally {
        File::delete($font);
    }
})->with(['the same' => [[], true], 'another name' => [['family' => 'other'], false], 'another weight' => [['weight' => '700'], false]]);

it('stores nothing of a file it can’t trust or use', function (Closure $break, string $reason) {
    ($this->export)($this->imported, $this->workspace);
    ($this->live)();
    $break->call($this);
    $pictures = Media::query()->count();
    [$code, $says] = ($this->receive)($this->as ?? null);
    expect($says)->toContain($reason)->and($code)->toBe(1)
        ->and(DB::table('sve_layout_revisions')->count() + DB::table('sve_layout_heads')->count() + DB::table('sve_layout_reviews')->count())->toBe(0)
        ->and(Media::query()->count())->toBe($pictures);
})->with([
    'changed on the way' => [fn () => File::put($this->file, str_replace('/visit', '/other', File::get($this->file))), 'The signature is not right'],
    'another key' => [fn () => config(['sunrice-visual-editor.layout_transfer_key' => str_repeat('x', 32)]), 'The signature is not right'],
    'a short key' => [fn () => config(['sunrice-visual-editor.layout_transfer_key' => 'short']), '32 characters or more'],
    'another file' => [fn () => File::put($this->file, "<html>\nhello\n"), 'not a layout file'],
    'cut off' => [fn () => File::put($this->file, substr(File::get($this->file), 0, -20)), 'A picture in the file is damaged'],
    'imported pages not switched on' => [fn () => config(['sunrice-visual-editor.layout_receive' => false]), 'LAYOUT_RECEIVE=true'],
    'another page' => [fn () => config(['sunrice-visual-editor.layout.path' => '/elsewhere']), 'not set up for layouts on this site'],
    'a missing field' => [fn () => config(['sunrice-visual-editor.layout.fields' => ['title' => 'text']]), 'not set up on this site: cover'],
    'not a designer' => [function () {
        $this->as = (string) $this->publisher->id;
    }, 'not a designer of /things/everything'],
    'nobody' => [function () {
        $this->as = '';
    }, '--designer='],
    'changes switched off' => [fn () => config(['sunrice-visual-editor.read_only' => true]), 'Changes may be switched off'],
    'nobody else to review' => [fn () => config(['sunrice-visual-editor.layout.reviewer' => (string) $this->designer->id]), 'Nobody else can review'],
]);

it('exports only what visitors get, and never over another file', function () {
    expect(Artisan::call('visual-editor:export-layout', ['page' => '/things/everything', 'file' => $this->file]))->toBe(1)
        ->and(Artisan::output())->toContain('No layout is published');
    File::put($this->file, 'mine');
    expect(preg_replace('/\s+/', ' ', ($this->export)([$this->liveSection(['title' => 'Kebun'])])))->toContain('Choose a name that does not exist yet')
        ->and(File::get($this->file))->toBe('mine');
    config(['sunrice-visual-editor.layout_activation' => false]);
    expect(Artisan::call('visual-editor:export-layout', ['page' => '/things/everything', 'file' => $this->file.'2']))->toBe(1)
        ->and(File::exists($this->file.'2'))->toBeFalse();
});
