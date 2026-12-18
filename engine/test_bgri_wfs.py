import unittest,urllib.parse
from bgri_wfs import read_bbox,CRS84
class CensusWfs(unittest.TestCase):
 def feature(self,code):return {'type':'Feature','properties':{'BGRI2021':code,'N_INDIVIDUOS':0},'geometry':{'type':'Polygon','coordinates':[]}}
 def test_pagination_coordinates_and_zero(self):
  calls=[]
  def fetch(url):
   q=urllib.parse.parse_qs(urllib.parse.urlsplit(url).query);calls.append(q);return {'type':'FeatureCollection','numberMatched':2,'features':[self.feature(q['startIndex'][0])]}
  result=read_bbox([-8.5,40.1,-8.4,40.3],fetch,1)
  self.assertEqual(len(result['features']),2);self.assertEqual(result['features'][0]['properties']['N_INDIVIDUOS'],0);self.assertEqual(calls[0]['srsName'],[CRS84]);self.assertEqual(calls[1]['startIndex'],['1'])
 def test_duplicate_and_truncation_rejected(self):
  for duplicate in [True,False]:
   calls=[]
   def fetch(url):
    calls.append(url);return {'type':'FeatureCollection','numberMatched':2,'features':[self.feature('a')] if len(calls)==1 or duplicate else []}
   with self.assertRaises(RuntimeError):read_bbox([-8.5,40.1,-8.4,40.3],fetch,1)
 def test_invalid_bounds_rejected(self):
  with self.assertRaises(ValueError):read_bbox([1,1,0,0])
