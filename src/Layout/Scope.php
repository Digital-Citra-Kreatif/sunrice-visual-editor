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
     * @param  array<string, string>  $fields
     * @param  list<array<string, mixed>>  $initial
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
        public array $fields,
        public array $initial,
        public ?string $kitParent = null,
    ) {}

    public static function forRequest(Request $request): ?self
    {
        $values = config('sunrice-visual-editor.layout');
        if (! is_array($values) || ($values['host'] ?? null) !== $request->getHost()) {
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

        // One `reviewer`, a list of `reviewers`, or both.
        $reviewers = array_values(array_unique(array_filter([$values['reviewer'] ?? null, ...(array) ($values['reviewers'] ?? [])],
            static fn (mixed $id): bool => (is_string($id) && $id !== '') || is_int($id))));
        if ($reviewers === []) {
            return null;
        }

        return new self(
            $values['site'], $values['host'], $values['path'], $values['template'], $values['locale'], $values['translation'],
            array_map('strval', $values['designers'] ?? []), array_map('strval', $reviewers), $values['fields'] ?? [], $values['initial'] ?? [],
        );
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

    public static function actor(?Authenticatable $user): string
    {
        return (string) $user?->getAuthIdentifier();
    }

    public static function writable(): bool
    {
        return config('sunrice-visual-editor.read_only') === false;
    }
}
