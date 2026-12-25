<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Console;

use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;
use PDOException;
use RuntimeException;
use Sunrice\VisualEditor\Actions\ReceiveLayout;
use Sunrice\VisualEditor\Layout\Preflight;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Support\Access;
use Symfony\Component\HttpKernel\Exception\HttpException;

final class ReceiveLayoutFile extends Command
{
    protected $signature = 'visual-editor:receive-layout
        {file : A file made by visual-editor:export-layout}
        {--designer= : The user ID of the designer it belongs to on this site}';

    protected $description = 'Store a page layout from another copy of the site as a draft and send it for review. It publishes nothing';

    public function handle(ReceiveLayout $receive): int
    {
        try {
            $id = (string) $this->option('designer');
            $user = $id === '' ? null : Auth::createUserProvider(config('auth.guards.'.Access::guard().'.provider'))?->retrieveById($id);
            if ($user === null) {
                throw new RuntimeException('Name one of the page’s designers with --designer=, by their user ID.');
            }
            $result = $receive->handle(Scope::all(Preflight::request()), $user, (string) $this->argument('file'));
        } catch (ValidationException $problem) {
            $this->components->error(implode(' ', $problem->validator->errors()->all()).' Nothing was stored.');

            return self::FAILURE;
        } catch (PDOException $problem) {
            // Its message is the statement, with the layout in it.
            logger()->error('Visual editor: the database refused a layout file', ['command' => $this->getName(), 'code' => $problem->getCode()]);
            $this->components->error('The database gave an error (code '.$problem->getCode().'). Nothing was stored. Try again in a moment; if the visual editor was updated, run php artisan migrate first.');

            return self::FAILURE;
        } catch (RuntimeException $problem) {
            // An HttpException is one too: those of saving a draft and asking for its review.
            $this->components->error($problem->getMessage() ?: 'This was refused'.($problem instanceof HttpException ? ' ('.$problem->getStatusCode().')' : '').'. Changes may be switched off on this site, or that person is missing a permission.');

            return self::FAILURE;
        }
        foreach ($result['notes'] as $note) {
            $this->components->warn($note);
        }
        $this->components->info($result['stored']
            ? 'Stored '.$result['page'].', as it was published on the other site on '.Carbon::parse($result['published'])->timezone(config('app.timezone'))->format('j F Y, H:i').', as a draft and sent it for review, with '.$result['pictures'].' new pictures. Visitors see it after a reviewer approved it and a publisher published it.'
            : 'This file was received before: nothing changed.');

        return self::SUCCESS;
    }
}
