"""Bounded census reads from the operational IGNISPYRO GeoServer."""
import json
import math
import urllib.parse
import urllib.request

ENDPOINT = 'https://ignispyro.pt/mission-control/ogc'
CRS84 = 'urn:ogc:def:crs:OGC:1.3:CRS84'


def remote(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'IGNISPYRO-Floods/1.0 (+https://ignispyro.pt)'})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def read_bbox(bbox, fetch=remote, page_size=1000):
    if len(bbox) != 4 or not all(isinstance(x, (int, float)) and math.isfinite(x) for x in bbox) or bbox[0] >= bbox[2] or bbox[1] >= bbox[3]:
        raise ValueError('Invalid census bbox')
    if not 1 <= page_size <= 1000:
        raise ValueError('Invalid page size')
    records, seen, offset, expected = [], set(), 0, None
    while True:
        query = urllib.parse.urlencode({'service': 'WFS', 'version': '2.0.0', 'request': 'GetFeature', 'typeNames': 'ignispyro_public:floods_bgri2021', 'outputFormat': 'application/json', 'srsName': CRS84, 'bbox': ','.join(map(str, bbox)) + ',' + CRS84, 'count': page_size, 'startIndex': offset, 'sortBy': 'BGRI2021 A'})
        page = fetch(ENDPOINT + '?' + query)
        if page.get('type') != 'FeatureCollection' or not isinstance(page.get('features'), list):
            raise RuntimeError('Invalid census WFS response')
        matched = page.get('numberMatched', page.get('totalFeatures'))
        if matched not in (None, 'unknown'):
            matched = int(matched)
            if matched < 0 or (expected is not None and matched != expected):
                raise RuntimeError('Census edition changed during pagination')
            expected = matched
        for feature in page['features']:
            code = feature.get('properties', {}).get('BGRI2021')
            if not isinstance(code, str) or not code or code in seen:
                raise RuntimeError('Missing or repeated census identifier')
            if not feature.get('geometry') or feature['geometry']['type'] not in ('Polygon', 'MultiPolygon'):
                raise RuntimeError('Census geometry unavailable')
            seen.add(code)
            records.append(feature)
        offset += len(page['features'])
        if expected is not None and offset > expected:
            raise RuntimeError('Inconsistent census count')
        if len(page['features']) < page_size or (expected is not None and offset == expected):
            break
        if offset >= 50000:
            raise RuntimeError('Pilot census query exceeds bounded extent')
    if expected is not None and len(records) != expected:
        raise RuntimeError('Incomplete census response')
    return {'type': 'FeatureCollection', 'features': records, 'source_url': ENDPOINT, 'source_layer': 'ignispyro_public:floods_bgri2021', 'census_year': 2021}
