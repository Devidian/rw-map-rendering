# Changelog

## Unreleased

## [0.1.10] - 2026-12-13

- fix: update Express to 5.3.0, proxy-addr to 2.0.8 and refresh transitive dependencies.
- security: apply available Debian package updates when building the runtime image.
- build: update Yarn, TypeScript, Jest and CI actions. Remove the unused Typia transformer and compiler patch.

## [0.1.9] - 2026-12-13

- fix: keep local rendering and other server uploads running during SFTP outages. Journal changed paths and retry bounded rclone attempts automatically.
- fix: timestamp renderer logs in UTC and report publication failures, progress and recovery.
- fix: serve transparent missing tiles for published layers in the Apache/PHP example and revalidate metadata.

## [0.1.8] - 2026-11-27

- perf: schedule polling independently per server ID so a slow server no longer delays the others. Terrain and satellite polling for the same ID retain their order.

## [0.1.7] - 2026-11-06

- feat: optionally acknowledge rendered Admin Utils terrain chunks per server after local cache and tile writes.
- fix: retain cached chunks and tiles across full syncs when acknowledged source rows have already been removed from Admin Utils.
- docs: document per-server tokens, persistent renderer storage, and the seven-day retention rollout.

## [0.1.5] - 2026-10-20

- feat: poll optional Admin Utils satellite images and publish a separate satellite tile pyramid when data exists.
- feat: publish changed map and satellite files over SFTP using rclone, with optional idle and hourly reconciliation.
- fix: keep SFTP full synchronization within a validated server directory and allow it to be disabled during initial seeding.

## [0.1.4] - 2026-09-08

- fix: preserve the renderer instance while writing metadata after a streamed full map synchronization.

## [0.1.3] - 2026-09-08

- fix: accept the `nextOffset: null` final-page marker emitted by Admin Utils map exports.

## [0.1.2] - 2026-09-08

- fix: consume paged native map exports safely, serialize concurrent renderer requests, and write full-sync pages directly to the source cache.
- docs: document direct public Admin Utils terrain-map access for standalone rendering.

## [0.1.1](https://github.com/Devidian/rw-map-rendering/compare/rw-map-rendering-v0.1.1...rw-map-rendering-v0.1.1) (2026-09-05)


### Features

* render maps from native plugin route ([542fff9](https://github.com/Devidian/rw-map-rendering/commit/542fff92bef2c5a6656eaec7276d7e3415502798))


### Bug Fixes

* persist sharded source cache safely ([232a50c](https://github.com/Devidian/rw-map-rendering/commit/232a50c7cc7e5f35d61f7a0269b0ce7b3ff3540e))

## [0.1.1](https://github.com/Devidian/rw-map-rendering/compare/rw-map-rendering-v0.1.0...rw-map-rendering-v0.1.1) (2026-09-05)


### Features

* render maps from native plugin route ([542fff9](https://github.com/Devidian/rw-map-rendering/commit/542fff92bef2c5a6656eaec7276d7e3415502798))


### Bug Fixes

* persist sharded source cache safely ([232a50c](https://github.com/Devidian/rw-map-rendering/commit/232a50c7cc7e5f35d61f7a0269b0ce7b3ff3540e))

## [0.1.0] - Unreleased

- Initial standalone map renderer scaffold.
