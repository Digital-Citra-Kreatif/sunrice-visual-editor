"""Install deterministic baseline fixtures into the disposable seeded workbench."""
import argparse
from pathlib import Path
import shutil

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("workbench", type=Path, help="Disposable vendor/orchestra/testbench-core/laravel")
parser.add_argument("tideline", type=Path, help="Tideline trial's fixtures directory")
args = parser.parse_args()
root = args.workbench.resolve()
assert root.parts[:2] == ("/", "tmp") and (root / "artisan").is_file()
views = root / "resources/views/cms"
assert (views / "collections/show.blade.php").is_file()
shutil.copyfile(args.tideline / "tideline-greenhouse.png", root / "public/tideline-greenhouse.png")
home = (args.tideline / "home.html").read_text().replace("/placeholder.png", "/tideline-greenhouse.png").replace("/posts/tideline-opens-trial-greenhouse", "/articles/first-post")
article = (args.tideline / "news-template.html").read_text().replace("{currentEntry.title}", "{{ $title }}")
landing = '<main lang="{{ request()->query(\'lang\') === \'id\' ? \'id\' : \'en\' }}">'
landing += ''.join(f"<section><h2>{{{{ request()->query('lang') === 'id' ? 'Bagian {i}' : 'Section {i}' }}}}</h2><p>Tideline</p></section>" for i in range(1, 31)) + "</main>"
stress = "<main>" + "".join(f"<p>Node {i}</p>" for i in range(1, 501)) + "</main>"
template = "@if (request()->query('fixture') === 'stress')\n" + stress + "\n@elseif (request()->query('fixture') === 'landing')\n" + landing + "\n@elseif ($page->home)\n" + home + "\n@else\n" + article + "\n@endif"
(views / "collections/show.blade.php").write_text("<!doctype html><html lang=\"{{ app()->getLocale() }}\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><x-sunrice-cms::seo /></head><body>" + template + "</body></html>")
