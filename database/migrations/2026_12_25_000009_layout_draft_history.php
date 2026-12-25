<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Finds a draft's older autosaves without reading the pages stored in them. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sve_layout_revisions', function (Blueprint $table): void {
            $table->index(['scope', 'actor', 'workspace', 'created_at', 'id'], 'sve_layout_revisions_history');
        });
    }

    public function down(): void
    {
        Schema::table('sve_layout_revisions', function (Blueprint $table): void {
            $table->dropIndex('sve_layout_revisions_history');
        });
    }
};
