<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Console;

use Illuminate\Console\Command;
use PDOException;
use RuntimeException;
use Sunrice\VisualEditor\Actions\ExportLayout;
use Sunrice\VisualEditor\Layout\Preflight;
use Sunrice\VisualEditor\Layout\Scope;

final class ExportLayoutFile extends Command
{
    protected $signature = 'visual-editor:export-layout
        {page : Its address, like /about}
        {file : The file to make}';

    protected $description = 'Write the published layout of a page to a signed file, for visual-editor:receive-layout on another copy of the site';

    public function handle(ExportLayout $export): int
    {
        $path = '/'.ltrim((string) $this->argument('page'), '/');
        $scope = array_find(Scope::all(Preflight::request()), static fn (Scope $page): bool => $page->path === $path);
        try {
            if ($scope === null) {
                throw new RuntimeException($path.' is not set up for layouts on this site.');
            }
            $pictures = $export->handle($scope, (string) $this->argument('file'));
        } catch (PDOException $problem) {
            // Its message is the statement, with the layout in it.
            logger()->error('Visual editor: the database refused a layout file', ['command' => $this->getName(), 'code' => $problem->getCode()]);
            $this->components->error('The database gave an error (code '.$problem->getCode().'). No file was made. Try again in a moment; if the visual editor was updated, run php artisan migrate first.');

            return self::FAILURE;
        } catch (RuntimeException $problem) {
            $this->components->error($problem->getMessage());

            return self::FAILURE;
        }
        $this->components->info('Wrote '.$path.' with '.$pictures.' pictures. On the other site, run php artisan visual-editor:receive-layout with this file.');

        return self::SUCCESS;
    }
}
