# Production GeoServer sources

The frontend reads the explicit public workspace through `https://ignispyro.pt/mission-control/ogc`. The protected portal keeps its existing login and module enrolment. No browser credentials or direct PostGIS access are distributed.

## Floods

Twenty geographic collections are stored as immutable PostGIS editions, with the original properties, extra GeoJSON members, original geometry and metadata preserved. Read-only views resolve an atomic current-edition pointer. A separate catalog retains metadata for legitimately empty footprints. Initial copied editions must be reconciled in full before publication.

The NAS IPMA/APA collector keeps its original atomic files and observation timestamps. IPMA catalogue and observation requests run sequentially to avoid the paired-request timeouts observed on the NAS; parsing, accumulation and last-valid fallback are unchanged. SGIF aggregation runs every five minutes against its fifteen-minute source, with the original calculations and a fifteen-minute staleness limit. `floods/sync.py` transfers station editions using a role limited to the two station datasets, a single connection, bounded files and a resource guard. Failed validation or a transaction failure preserves the previous edition. The archive refresher streams one of three changing geographic copies every five minutes (each approximately fifteen minutes), and one of fifteen static copies each hour. It retains dated editions and stops on resource pressure or unexpected count changes. Metadata-only editions reuse verified feature rows, preserving the original edition history without rewriting geometry. This cadence is distinct from station collection; source timestamps remain visible. Credentials and private paths belong in the NAS private configuration, never Git.

The MapLibre client checks feature counts, pagination, edition consistency and restores original property types. It never substitutes an ArcGIS query when GeoServer fails. Hydraulic output remains experimental: migration does not validate the current inundation model.

## Carta Militar

`military/tpk_reader.py` reads stored compact-cache V1 tiles directly, without extracting the archive. `tpk_wms.py` is an internal, bounded WMS source cascaded through GeoServer and GeoWebCache WMTS. It must have no public host port. Archive and proof mounts are read-only; the raw package is private. The source refuses maps unless the independent complete-file SHA256 proof, size and modification time match. Sample tile decoding alone cannot authorize publication.

Use a 1 by 1 GeoWebCache metatile with the constrained GeoServer heap. Source maximum level is16. Label the package as cache22/05/2019; that is not proof of a current cartographic survey. No package binary, credentials, backups or private database snapshots are included here.

## Acceptance

Production acceptance requires HTTPS WFS counts and original-property comparisons, WMS and WMTS source-image checks, actual desktop/mobile UI interactions, preservation of protected routes and two real collector update cycles. Code tests or a successful GitHub deployment alone do not establish production acceptance. Preserve existing ArcGIS layers and editing dependencies until replacements and real updates are accepted.

## Browser resource use

The WFS client serializes geographic requests and rejects mixed editions. Census exposure queries retry bounded temporary resource responses, retaining valid zero values. Flood return-period selection stays disabled until its corresponding geometry is ready; scenario labels follow the selection across live refreshes.

Map documents send only their origin as the HTTP referrer required by the OpenStreetMap standard tile service. The light option uses the same attributed tiles with a grayscale paint. It does not depend on unkeyed CARTO basemaps. Do not bulk download or prefetch OpenStreetMap tiles.
