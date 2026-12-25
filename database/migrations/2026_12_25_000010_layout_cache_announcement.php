<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sve_layout_active', function (Blueprint $table): void {
            // The epoch the page cache was told about: another one than `epoch` after an interrupted publish.
            $table->uuid('announced')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('sve_layout_active', function (Blueprint $table): void {
            $table->dropColumn('announced');
        });
    }
};
