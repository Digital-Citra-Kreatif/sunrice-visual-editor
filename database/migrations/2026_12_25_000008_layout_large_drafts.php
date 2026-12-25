<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Room for every layout the editor accepts. On MySQL and MariaDB a text column ends at 64 KB; elsewhere it has no such end. */
return new class extends Migration
{
    public function up(): void
    {
        if (in_array(DB::connection()->getDriverName(), ['mysql', 'mariadb'], true)) {
            Schema::table('sve_layout_revisions', fn (Blueprint $table) => $table->mediumText('tree')->change());
            Schema::table('sve_layout_releases', fn (Blueprint $table) => $table->mediumText('css')->change());
        }
    }

    public function down(): void
    {
        // Narrower columns would cut off drafts saved since.
    }
};
