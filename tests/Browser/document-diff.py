"""Compare every trusted site at both widths. Requires Pillow."""
import csv
from pathlib import Path
import sys

from PIL import Image, ImageChops


def metrics(a, b):
    # Difference uses the overlap. All unmatched rows count against the score.
    pixels = max(a.width, b.width) * max(a.height, b.height)
    red, green, blue = ImageChops.difference(a, b).split()
    hist = ImageChops.lighter(ImageChops.lighter(red, green), blue).histogram()
    return 100 * hist[0] / pixels, 100 * sum(hist[:9]) / pixels


root, output = map(Path, sys.argv[1:])
sites = sorted(p.name for p in root.iterdir() if (p / "index.html").is_file())
if not sites:
    sys.exit("Missing fixtures")
writer = csv.writer(sys.stdout)
writer.writerow(["site", "width", "source_height", "output_height", "exact", "match",
                 "viewport_exact", "viewport_match"])
failed = False
for site in sites:
    for width, height in [(1440, 900), (390, 844)]:
        a, b = [Image.open(output / f"{site}-{width}-{i}.png").convert("RGB") for i in range(2)]
        if a.width != width or b.width != width or min(a.height, b.height) < height:
            sys.exit(f"Unexpected viewport for {site} at {width}")
        box = (0, 0, width, height)
        scores = (*metrics(a, b), *metrics(a.crop(box), b.crop(box)))
        writer.writerow([site, width, a.height, b.height, *(round(v, 4) for v in scores)])
        failed |= min(scores[1], scores[3]) < 95
sys.exit(int(failed))
