<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** The site a received version came from, and when it was published there. Empty for work of this site, and for files received before this. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sve_layout_revisions', function (Blueprint $table): void {
            $table->string('origin')->nullable();
            $table->timestamp('origin_published_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('sve_layout_revisions', function (Blueprint $table): void {
            $table->dropColumn(['origin', 'origin_published_at']);
        });
    }
};
