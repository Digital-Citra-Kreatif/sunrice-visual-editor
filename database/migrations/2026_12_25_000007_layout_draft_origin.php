<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** The release a draft was started from. Empty for the original page, and for drafts from before this. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sve_layout_revisions', function (Blueprint $table): void {
            $table->uuid('release')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('sve_layout_revisions', function (Blueprint $table): void {
            $table->dropColumn('release');
        });
    }
};
