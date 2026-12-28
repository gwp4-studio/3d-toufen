# 從 Overture Maps 抓頭份市中心的建物輪廓與商家點位，存成 data/raw/overture-*.json。
# 需要 duckdb：python3 -m venv .venv && .venv/bin/pip install duckdb && .venv/bin/python tools/fetch-overture.py
# 授權：建物 ODbL、商家 CDLA Permissive 2.0。
import duckdb, json, os, sys

RELEASE = sys.argv[1] if len(sys.argv) > 1 else "2026-12-16.0"
W, S, E, N = 120.889, 24.674, 120.924, 24.712
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "raw")
c = duckdb.connect()
c.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
base = f"s3://overturemaps-us-west-2/release/{RELEASE}"
bb = f"bbox.xmin<{E} AND bbox.xmax>{W} AND bbox.ymin<{N} AND bbox.ymax>{S}"

rows = c.execute(f"""SELECT id, names.primary, height, num_floors, class, sources[1].dataset, ST_AsGeoJSON(geometry)
  FROM read_parquet('{base}/theme=buildings/type=building/*', hive_partitioning=1) WHERE {bb}""").fetchall()
buildings = [dict(id=r[0], name=r[1], height=r[2], floors=r[3], cls=r[4], source=r[5], geometry=json.loads(r[6])) for r in rows]
json.dump(dict(release=RELEASE, bbox=[W, S, E, N], buildings=buildings), open(os.path.join(root, "overture-buildings.json"), "w"), ensure_ascii=False)

rows = c.execute(f"""SELECT id, names.primary, basic_category, taxonomy.primary, confidence, sources[1].dataset,
    phones[1], websites[1], addresses[1].freeform, brand.names.primary, ST_X(geometry), ST_Y(geometry)
  FROM read_parquet('{base}/theme=places/type=place/*', hive_partitioning=1) WHERE {bb}""").fetchall()
places = [dict(id=r[0], name=r[1], category=r[2], taxonomy=r[3], confidence=r[4], source=r[5], phone=r[6], web=r[7], addr=r[8], brand=r[9], lon=r[10], lat=r[11]) for r in rows]
json.dump(dict(release=RELEASE, bbox=[W, S, E, N], places=places), open(os.path.join(root, "overture-places.json"), "w"), ensure_ascii=False)
rows = c.execute(f"""SELECT number, street, unit, postcode, ST_X(geometry), ST_Y(geometry)
  FROM read_parquet('{base}/theme=addresses/type=address/*', hive_partitioning=1) WHERE {bb}""").fetchall()
addresses = [dict(number=r[0], street=r[1], unit=r[2], postcode=r[3], lon=round(r[4], 7), lat=round(r[5], 7)) for r in rows]
json.dump(dict(release=RELEASE, bbox=[W, S, E, N], addresses=addresses), open(os.path.join(root, "overture-addresses.json"), "w"), ensure_ascii=False)

rows = c.execute(f"""SELECT subtype, ST_AsGeoJSON(geometry)
  FROM read_parquet('{base}/theme=base/type=land_cover/*', hive_partitioning=1) WHERE {bb} AND subtype IN ('forest','shrub','grass','crop','wetland')""").fetchall()
cover = [dict(subtype=r[0], geometry=json.loads(r[1])) for r in rows]
json.dump(dict(release=RELEASE, bbox=[W, S, E, N], cover=cover), open(os.path.join(root, "overture-landcover.json"), "w"), ensure_ascii=False)
print(f"buildings {len(buildings)} / places {len(places)} / addresses {len(addresses)} / land cover {len(cover)}")
