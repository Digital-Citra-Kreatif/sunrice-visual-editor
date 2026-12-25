<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** What a release showed when it was published. Releases from before have none and are drawn from their sections. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sve_layout_releases', function (Blueprint $table): void {
            $table->mediumText('html')->nullable();
            $table->string('html_digest', 64)->nullable();
            // The published pictures and texts it was drawn with, by field.
            $table->mediumText('content')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('sve_layout_releases', function (Blueprint $table): void {
            $table->dropColumn(['html', 'html_digest', 'content']);
        });
    }
};
