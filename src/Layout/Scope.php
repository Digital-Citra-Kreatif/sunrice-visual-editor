<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\Request;
use Sunrice\VisualEditor\Support\Access;

final readonly class Scope
{
    /**
     * @param  list<string>  $designers
     * @param  list<string>  $reviewers
     * @param  list<string>  $publishers
     * @param  array<string, string>  $fields
     * @param  list<array<string, mixed>>  $initial
     * @param  array<mixed>  $cards  how a repeater's fields fill cards, by field
     * @param  array<mixed>  $collections  which entries fill cards, by field
     */
    public function __construct(
        public string $site,
        public string $host,
        public string $path,
        public string $template,
        public string $locale,
        public int $translation,
        public array $designers,
        public array $reviewers,
        public array $publishers,
        public array $fields,
        public array $initial,
        public ?string $kitParent = null,
        public array $cards = [],
        public array $collections = [],
    ) {}

    /**
     * The pages whose layout is edited here, on the request's host: the one
     * `layout` describes, then those of `layout.pages`. One with a mistake in
     * it is left out and the others stay (the preflight names it).
     *
     * @return list<self>
     */
    public static function all(Request $request): array
    {
        $scopes = [];
        foreach (self::configured() as $values) {
            $scope = self::make($values, $request->getHost());
            if ($scope !== null) {
                // An address belongs to the first page that names it, as it does for visitors.
                $scopes[$scope->path] ??= $scope;
            }
        }

        return array_values($scopes);
    }

    /** The first page: the one `layout` itself describes. Site kits and single-page sites use only this one. */
    public static function forRequest(Request $request): ?self
    {
        return self::make(self::configured()[0] ?? [], $request->getHost());
    }

    /** The page a visitor asks for, when its layout is edited here. */
    public static function forPage(Request $request): ?self
    {
        foreach (self::configured() as $values) {
            if (($values['path'] ?? null) === $request->getPathInfo() && ($scope = self::make($values, $request->getHost())) !== null) {
                return $scope;
            }
        }

        return null;
    }

    /**
     * What names this page in an address of the panel; nothing on a site with one page.
     *
     * @return array{page?: string}
     */
    public function query(Request $request): array
    {
        return count(self::all($request)) > 1 ? ['page' => $this->key()] : [];
    }

    /**
     * The pages someone has a part in.
     *
     * @return list<self>
     */
    public static function of(Request $request, ?Authenticatable $user): array
    {
        return $user === null ? [] : array_values(array_filter(self::all($request),
            static fn (self $scope): bool => $scope->designer($user) || $scope->reviewer($user) || $scope->publisher($user)));
    }

    /** @return list<array<mixed>> each page's settings, with what it takes from the first */
    public static function configured(): array
    {
        $first = config('sunrice-visual-editor.layout');
        if (! is_array($first)) {
            return [];
        }
        // What the developer built belongs to one page, and a page has either form of reviewers.
        $shared = array_diff_key($first, ['pages' => 0, 'initial' => 0, 'kit_pages' => 0]);
        $pages = [];
        $more = $first['pages'] ?? [];
        foreach (is_array($more) ? $more : [null] as $page) {
            $reviewers = isset($page['reviewer']) || isset($page['reviewers']) ? ['reviewer' => 0, 'reviewers' => 0] : [];
            // What is no page keeps its place, for the preflight to name.
            $pages[] = is_array($page) ? $page + array_diff_key($shared, $reviewers) : [];
        }

        return [$first, ...$pages];
    }

    /** @param array<mixed> $values */
    public static function make(array $values, string $host): ?self
    {
        if (($values['host'] ?? null) !== $host) {
            return null;
        }
        foreach (['site', 'path', 'template', 'locale'] as $key) {
            if (! is_string($values[$key] ?? null) || $values[$key] === '') {
                return null;
            }
        }
        if (! is_int($values['translation'] ?? null) || ! preg_match('~^/(?!/)[^?#]*$~D', $values['path'])
            || ! preg_match('/^[a-zA-Z0-9_.-]+$/D', $values['locale'])) {
            return null;
        }
        // A setting of the wrong kind turns off its own page, not the others.
        $fields = $values['fields'] ?? [];
        $initial = $values['initial'] ?? [];
        if (! is_array($fields) || ! is_array($initial)) {
            return null;
        }
        // One `reviewer`, a list of `reviewers`, or both.
        $reviewers = self::people([$values['reviewer'] ?? null, ...(array) ($values['reviewers'] ?? [])]);
        if ($reviewers === []) {
            return null;
        }

        return new self(
            $values['site'], $values['host'], $values['path'], $values['template'], $values['locale'], $values['translation'],
            self::people((array) ($values['designers'] ?? [])), $reviewers, self::people((array) ($values['publishers'] ?? [])),
            $fields, $initial, null,
            is_array($values['cards'] ?? null) ? $values['cards'] : [], is_array($values['collections'] ?? null) ? $values['collections'] : [],
        );
    }

    /**
     * @param  array<mixed>  $ids
     * @return list<string>
     */
    private static function people(array $ids): array
    {
        return array_values(array_unique(array_map('strval', array_filter($ids,
            static fn (mixed $id): bool => (is_string($id) && $id !== '') || is_int($id)))));
    }

    public function key(): string
    {
        $identity = [$this->site, $this->host, $this->path, $this->template, $this->locale, $this->translation];

        return hash('sha256', serialize($this->kitParent === null ? $identity : ['kit', $this->kitParent, $identity]));
    }

    public function designer(?Authenticatable $user): bool
    {
        return Access::may($user, Access::DRAFT) && in_array(self::actor($user), $this->designers, true);
    }

    public function reviewer(?Authenticatable $user): bool
    {
        return Access::may($user, Access::REVIEW) && in_array(self::actor($user), $this->reviewers, true);
    }

    public function publisher(?Authenticatable $user): bool
    {
        return Access::may($user, Access::PUBLISH) && in_array(self::actor($user), $this->publishers, true);
    }

    public static function actor(?Authenticatable $user): string
    {
        return (string) $user?->getAuthIdentifier();
    }

    public static function writable(): bool
    {
        return config('sunrice-visual-editor.read_only') === false;
    }
}
