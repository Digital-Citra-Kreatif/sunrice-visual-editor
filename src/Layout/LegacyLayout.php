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
            $reason = $template['reason'] ?? __('The rest of the page comes from this template. A developer changes it in the site’s code.');
        } catch (TemplateNotFound) {
            $reason = __('This template can’t be found. Ask your developer.');
        }

        return ['path' => $path, 'reason' => $reason];
    }
}
