# Tile publication
<!-- codemap-id: rw-map-rendering/publication -->

## Responsibility

Publish generated tiles and metadata using configured archive, rsync or SFTP paths.

## Source and tests

- [Archive publisher](../../src/service/archive-publisher.ts), [rsync publisher](../../src/service/rsync-publisher.ts), and [SFTP publisher](../../src/service/sftp-publisher.ts) implement publication.
- [Configuration](../../src/utils/app-config.ts) selects output and publication. [Publisher tests](../../tests/archive-publisher.test.ts) and [rsync tests](../../tests/rsync-publisher.test.ts) exercise delivery.
- [Apache/PHP archive tile server](../../examples/archive-webspace/README.md) serves archived PNGs and a transparent response for gaps in published layers.
- [SFTP queue](../../src/service/sftp-queue.ts) journals changed paths under the publication root's private `.state`, serializes attempts per server and limits global concurrency. [rclone runner](../../src/service/rclone.ts) owns process cancellation. [Queue tests](../../tests/sftp-queue.test.ts) exercise replay, isolation, retry and shutdown.
