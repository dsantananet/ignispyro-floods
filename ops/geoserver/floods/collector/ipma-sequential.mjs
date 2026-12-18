/* QNAP connection isolation: do not overlap the two IPMA source requests. */
export async function readIpmaSources(get,signal){
 const base='https://api.ipma.pt/open-data/observation/meteorology/stations/';
 const catalogue=await get(base+'stations.json',signal);
 const observations=await get(base+'observations.json',signal);
 return [catalogue,observations];
}
