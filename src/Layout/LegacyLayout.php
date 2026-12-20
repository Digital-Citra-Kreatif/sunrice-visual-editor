<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Sunrice\VisualEditor\Templates\TemplateNotFound;
use Sunrice\VisualEditor\Templates\TemplateRepository;

final readonly class LegacyLayout
{
    public function __construct(private TemplateRepository $templates) {}

    /** @return array{path: string, reason: string} */
    public function locked(Scope $scope): array
    {
        $path = substr($scope->template, 4);
        $path = str_replace('.', '/', $path).'.blade.php';
        try {
            $template = $this->templates->read($path);
            $reason = $template['reason'] ?? 'Existing Blade is outside the registered layout slots. Review source changes through Git.';
        } catch (TemplateNotFound) {
            $reason = 'The configured template is unavailable.';
        }

        return ['path' => $path, 'reason' => $reason];
    }
}
