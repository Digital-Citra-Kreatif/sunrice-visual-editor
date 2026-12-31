<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Support;

use JsonSerializable;
use Stringable;

/**
 * Why something can't be done, for two readers. As a string it is English:
 * for agents, logs and exceptions. In JSON, which is what the panel gets,
 * it is in the reader's language (lang/id.json).
 */
final class Words implements JsonSerializable, Stringable
{
    /** @param  array<string, string|int|self>  $values  what goes in the place of each `:name` */
    private function __construct(private readonly string $english, private readonly array $values) {}

    /** @param  array<string, string|int|self>  $values */
    public static function of(string $english, array $values = []): self
    {
        return new self($english, $values);
    }

    /** In the language of whoever is signed in. */
    public function told(): string
    {
        return $this->filled((string) __($this->english), fn (string|int|self $value): string => $value instanceof self ? $value->told() : (string) $value);
    }

    public function jsonSerialize(): string
    {
        return $this->told();
    }

    public function __toString(): string
    {
        return $this->filled($this->english, strval(...));
    }

    /** @param  callable(string|int|self): string  $read */
    private function filled(string $text, callable $read): string
    {
        $places = [];
        foreach ($this->values as $name => $value) {
            $places[':'.$name] = $read($value);
        }

        return strtr($text, $places);
    }
}
