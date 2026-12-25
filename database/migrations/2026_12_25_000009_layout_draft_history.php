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
            $table->index(['scope', 'actor', 'workspace', 'created_at', 'id'], self::name());
        });
    }

    public function down(): void
    {
        Schema::table('sve_layout_revisions', function (Blueprint $table): void {
            $table->dropIndex(self::name());
        });
    }

    /** PostgreSQL and SQLite have one list of index names for all tables, so two sites in one database need two. */
    private static function name(): string
    {
        return Schema::getConnection()->getTablePrefix().'sve_layout_revisions_history';
    }
};
