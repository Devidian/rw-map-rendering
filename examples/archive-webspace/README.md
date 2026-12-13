# Apache/PHP archive tile server

Copy `.htaccess` and `archive-tile.php` into the public tile root. The renderer
publishes `server-<id>/metadata.json`, optional satellite metadata, and ZIP
archives at `server-<id>/<z>/<x>.zip` or
`server-<id>/satellite/<z>/<x>.zip`. Apache maps the existing PNG URLs to PHP;
metadata JSON remains a static file. PHP requires the ZIP extension.

Missing tiles in a published terrain or satellite layer return a transparent
PNG with HTTP 200 and `Cache-Control: no-store`. Each layer is published when
its `metadata.json` exists. Unknown maps and unpublished layers return HTTP 404,
and unreadable ZIP archives return HTTP 503. With Apache `mod_headers`, the
rules require caches to revalidate metadata when a client reopens the map.

Upload these two example files separately from the renderer. The renderer only
publishes the per-server trees and does not modify files at the web root.
Keep `PUBLISH_MODE=archive` on the renderer. Set `SFTP_TARGET` or
`RSYNC_TARGET` as described in the main README. A plain static server cannot
serve the archive mode without an equivalent tile reader or a client that
reads ZIPs directly.
