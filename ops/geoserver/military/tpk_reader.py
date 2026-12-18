"""Bounded random reads of ZIP_STORED Esri compact-cache V1 tiles.

No extraction, ArcGIS request or mutation. Promotion requires a separately
verified full-package checksum; decoding a sample is not that verification.
"""
import struct,zipfile,xml.etree.ElementTree as ET,re
from pathlib import Path

class TilePackage:
 def __init__(self,path):
  self.path=Path(path);self.members={};self.offsets={}
  with zipfile.ZipFile(self.path) as z:
   for info in z.infolist():
    self.members[info.filename.casefold()]=info
   conf=ET.fromstring(z.read('v101/Layers/conf.xml'))
   assert conf.findtext('.//StorageFormat')=='esriMapCacheStorageModeCompact'
   assert conf.findtext('.//PacketSize')=='128'
   assert conf.findtext('.//LatestWKID')=='3857'
   assert conf.findtext('.//TileCols')==conf.findtext('.//TileRows')=='256'
   self.levels={int(e.findtext('LevelID')):float(e.findtext('Resolution')) for e in conf.findall('.//LODInfo')}
   stored={int(match.group(1)) for name in self.members if (match:=re.search(r'/_alllayers/l(\d{2})/.*\.bundle$',name))}
   self.levels={level:resolution for level,resolution in self.levels.items() if level in stored}
   if not self.levels:raise ValueError('Archive contains no advertised stored level')
   self.bounds=None
   if 'v101/layers/conf.cdi' in self.members:
    envelope=ET.fromstring(z.read(self.members['v101/layers/conf.cdi']))
    self.bounds=[float(envelope.findtext(key)) for key in ['XMin','YMin','XMax','YMax']]
  for key,info in self.members.items():
   if key.endswith(('.bundle','.bundlx')) and (info.compress_type!=zipfile.ZIP_STORED or info.flag_bits&1):raise ValueError('Unsupported compressed/encrypted tile member')
 def read(self,f,name,offset,count):
  name=name.casefold();info=self.members.get(name)
  if info is None:return None
  if offset<0 or count<0 or offset+count>info.file_size:raise ValueError('Tile offset outside member')
  if name not in self.offsets:
   f.seek(info.header_offset);header=f.read(30)
   if header[:4]!=b'PK\x03\x04':raise ValueError('Invalid ZIP local header')
   n,e=struct.unpack_from('<HH',header,26);self.offsets[name]=info.header_offset+30+n+e
  f.seek(self.offsets[name]+offset);b=f.read(count)
  if len(b)!=count:raise ValueError('Truncated tile package')
  return b
 def tile(self,level,row,column):
  if type(level)!=int or type(row)!=int or type(column)!=int or level not in self.levels or not (0<=row<2**level and 0<=column<2**level):raise ValueError('Invalid tile coordinate')
  stem=f'v101/Layers/_alllayers/L{level:02d}/R{row//128*128:04x}C{column//128*128:04x}'
  with self.path.open('rb') as f:
   index=self.read(f,stem+'.bundlx',16+5*((column%128)*128+row%128),5)
   if index is None:return None
   offset=int.from_bytes(index,'little')
   if offset==0:return None
   word=self.read(f,stem+'.bundle',offset,4)
   if word is None:return None
   size=int.from_bytes(word,'little')
   if size==0:return None
   if size>1024*1024:raise ValueError('Tile exceeds size bound')
   return self.read(f,stem+'.bundle',offset+4,size)
