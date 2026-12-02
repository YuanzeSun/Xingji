"""Prepare the playground's boundaries from CTAmap and geoBoundaries.

Usage: python scripts/prepare-place-footprints.py province.gpkg prefecture.gpkg taiwan.geojson
Requires Shapely 2.1. See public/place-footprints/NOTICE.txt for the source files.
"""

import gzip
import json
import sqlite3
import sys
from pathlib import Path

from shapely import coverage_simplify, from_wkb
from shapely.geometry import shape


def read_gpkg(path, code, name):
    with sqlite3.connect(path) as db:
        table, geometry = db.execute("SELECT table_name, column_name FROM gpkg_geometry_columns").fetchone()
        for region, label, blob in db.execute(f'SELECT "{code}", "{name}", "{geometry}" FROM "{table}" ORDER BY "{code}"'):
            envelope_bytes = (0, 32, 48, 48, 64)[(blob[3] >> 1) & 7]
            yield region, label, from_wkb(blob[8 + envelope_bytes:])


def rings(geometry):
    polygons = geometry.geoms if geometry.geom_type == 'MultiPolygon' else [geometry]
    return [[[[round(lon, 4), round(lat, 4)] for lon, lat in ring.coords[:-1]]
             for ring in (polygon.exterior, *polygon.interiors)] for polygon in polygons]


def packed(rows):
    return [[code, name, rings(geometry)] for code, name, geometry in rows]


TAIWAN_NAMES = dict(zip(
    ('Hsinchu County', 'Miaoli County', 'Matsu Islands', 'Kinmen', 'Chiayi County',
     'Yilan County', 'Nantou County', 'Changhua County', 'Pingtung County', 'Taitung County',
     'Hualien County', 'Penghu', 'Yunlin County', 'Chiayi', 'Hsinchu', 'Keelung',
     'Taichung', 'Taoyuan', 'New Taipei', 'Tainan', 'Taipei', 'Kaohsiung'),
    ('新竹县', '苗栗县', '连江县', '金门县', '嘉义县', '宜兰县', '南投县', '彰化县', '屏东县',
     '台东县', '花莲县', '澎湖县', '云林县', '嘉义市', '新竹市', '基隆市', '台中市',
     '桃园市', '新北市', '台南市', '台北市', '高雄市'),
))


def main(province_file, city_file, taiwan_file):
    provinces = list(read_gpkg(province_file, '省级码', '省'))
    boundaries = coverage_simplify([geometry for _, _, geometry in provinces], .017)
    provinces = [(code, name, geometry) for (code, name, _), geometry in zip(provinces, boundaries)]
    cities = [(code, name, geometry.simplify(.012)) for code, name, geometry in
              read_gpkg(city_file, '区划码', '地名') if code != '710000']
    source = json.loads(Path(taiwan_file).read_text(encoding='utf-8'))['features']
    taiwan = sorted((f"tw:{feature['properties']['shapeID']}", TAIWAN_NAMES[feature['properties']['shapeName']],
                     shape(feature['geometry']).simplify(.006)) for feature in source)
    data = {'province': packed(provinces), 'city': packed(cities), 'taiwan': packed(taiwan)}
    output = Path(__file__).resolve().parents[1] / 'public/place-footprints/regions.json.gz'
    output.write_bytes(gzip.compress(json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode(), mtime=0))


if __name__ == '__main__':
    main(*sys.argv[1:])
