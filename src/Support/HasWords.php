<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Support;

/** An exception whose message is English, with what the panel says of it in the reader's language. */
trait HasWords
{
    public function __construct(public readonly string|Words $words)
    {
        parent::__construct((string) $words);
    }
}
