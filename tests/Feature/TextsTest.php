<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Ramsey\Uuid\Uuid;
use Sunrice\VisualEditor\Layout\FragmentImport;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;
use Symfony\Component\Finder\Finder;

/*
 * The panel in Indonesian: every text people read is there, and what is saved
 * is the same whatever language it was made in.
 */

pest()->group('databases');

uses(WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

/** @return list<string> every text the panel's pages and answers say */
function saidTexts(): array
{
    $text = "'((?:[^'\\\\]|\\\\.)*)'";
    $said = array_values(Access::LABELS);
    foreach (Finder::create()->files()->in([__DIR__.'/../../src', __DIR__.'/../../resources'])->name(['*.php', '*.ts', '*.tsx']) as $file) {
        // Comments say nothing, and what stands in {{ }} is written into the site's templates.
        $code = (string) preg_replace(['~^\s*(?:\*|//|/\*).*$~m', '~\{\{ __\(.*?\) \}\}~'], '', $file->getContents());
        preg_match_all("/(?:(?:\b__|\bt|\breject)\(|->(?:label|group)\(|\\\$warnings\[\] = \[)\s*{$text}/", $code, $matches);
        $said = [...$said, ...array_map(stripslashes(...), $matches[1])];
    }

    return array_values(array_unique($said));
}

/** @return array<string, string> */
function indonesian(string $directory): array
{
    return json_decode((string) file_get_contents("{$directory}/lang/id.json"), true, flags: JSON_THROW_ON_ERROR);
}

beforeEach(function () {
    $this->ours = indonesian(__DIR__.'/../..');
    $this->theirs = [...indonesian(__DIR__.'/../../vendor/sunrice/admin'), ...indonesian(__DIR__.'/../../vendor/sunrice/cms')];
});

it('says everything in Indonesian too, with the same values in it', function () {
    $all = [...$this->theirs, ...$this->ours];
    expect(count(saidTexts()))->toBeGreaterThan(1000)
        ->and(array_values(array_filter(saidTexts(), fn (string $text): bool => ! isset($all[$text]))))->toBe([])
        ->and(array_values(array_diff(array_keys($this->ours), saidTexts())))->toBe([]);

    $values = function (string $text): array {
        preg_match_all('/:[a-z]+/', $text, $names);
        $names = array_unique($names[0]);
        sort($names);

        return $names;
    };
    foreach ($this->ours as $english => $text) {
        expect($values($text))->toBe($values($english), $english);
    }
});

it('gives no text of the panel another meaning: all packages share one list of words', function () {
    expect(array_keys(array_diff_assoc(array_intersect_key($this->ours, $this->theirs), $this->theirs)))->toBe([]);

    // Words of packages that are not installed here: what they mean there.
    $elsewhere = ['Review' => 'Ulasan', 'Weight' => 'Berat', 'Copied' => 'Disalin', 'Something went wrong.' => 'Terjadi kesalahan.'];
    expect(array_diff_assoc(array_intersect_key($this->ours, $elsewhere), $elsewhere))->toBe([]);
});

it('saves, imports and publishes the same bytes in both languages', function () {
    $this->setUpPublishedLayout();
    $this->freezeSecond();
    config(['sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    $html = '<section style="position:fixed;color:#112233"><h1 class="big">Tideline</h1><p>Local copy</p><a href="/visit">Visit</a></section>';
    $import = function (?string $ticket = null) use ($html) {
        // Only on the maker's own computer, where a request also needs its token.
        app()->instance('env', 'local');
        $answer = $this->actingAs($this->designer)->call('POST', $this->url.'/import', [], [], [], array_filter([
            'CONTENT_TYPE' => 'text/plain', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token(), 'HTTP_X_CONFIRM_IMPORT' => $ticket,
        ]), $html);
        app()->instance('env', 'testing');

        return $answer;
    };
    $section = $this->liveSection(['title' => 'Coastal seeds', 'caption' => 'Private caption']);
    $page = (string) $this->get('/things/everything')->getContent();
    $made = $said = $shown = [];
    foreach (['en', 'id'] as $language) {
        DB::beginTransaction();
        // The same ids and the same minute, so nothing is left to differ but the language.
        $count = 0;
        Str::createUuidsUsing(function () use (&$count) {
            return Uuid::fromString(sprintf('00000000-0000-4000-8000-%012d', ++$count));
        });
        config(['sunrice-admin.locale' => $language]);
        $this->head = $this->epoch = null;
        $review = $import()->assertOk()->json();
        $import($review['ticket'])->assertOk();
        ($this->publish)($section);
        $made[$language] = array_map(fn (string $table): array => DB::table($table)->orderBy('id')->get()->map(fn (object $row): array => (array) $row)->all(),
            ['revisions' => 'sve_layout_revisions', 'releases' => 'sve_layout_releases']);
        $said[$language] = [$review['warnings'], $import(' ')->assertConflict()->json('message')];
        $shown[$language] = [$review['tree'], (string) $this->get('/things/everything')->getContent()];
        DB::rollBack();
    }
    Str::createUuidsNormally();

    expect($made['id'])->toBe($made['en'])
        ->and($made['en']['revisions'])->toHaveCount(2)->and($made['en']['releases'])->toHaveCount(1)
        ->and($shown['id'])->toBe($shown['en'])
        ->and($shown['en'][1])->toContain('Coastal seeds')->not->toBe($page)
        // Only what is said about it is in another language.
        ->and($said['en'][0])->toContain('#1: position can’t be used here and was left out')
        ->and($said['id'][0])->toContain('#1: position tidak bisa dipakai di sini dan tidak diikutkan')
        ->and($said['id'][1])->not->toBe($said['en'][1]);
});

it('says what an import can’t take in the language of the panel', function () {
    app()->setLocale('id');
    expect(fn () => (new FragmentImport)->convert('<form/><p onclick="run()">No</p>', []))
        ->toThrow(ValidationException::class, '#1 · formulir, kolom isian, atau tombol • #2 · p onclick');
});
