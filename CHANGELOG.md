# Changelog

## [0.8.1](https://github.com/hsrcpay/izci/compare/v0.8.0...v0.8.1) (2026-12-29)


### Bug Fixes

* use the newest packages from their releases in place of vendor/ ([d50d3bc](https://github.com/hsrcpay/izci/commit/d50d3bccb7451bf75dfa5b6a3d713feba49a0304))

## [0.8.0](https://github.com/hsrcpay/izci/compare/v0.7.0...v0.8.0) (2026-12-29)


### Features

* add a container image and a send-only password from the settings ([#16](https://github.com/hsrcpay/izci/issues/16)) ([7bf3093](https://github.com/hsrcpay/izci/commit/7bf30938d2b2f9e315c8d7a39f01f548b13340ee))
* write the journal into segments when SIGTERM or SIGINT ends the server ([072be54](https://github.com/hsrcpay/izci/commit/072be54982644bcd767433a70548a9f467360803))


### Bug Fixes

* **ui:** open a trace in the stream named like the one of its log line ([8daa59b](https://github.com/hsrcpay/izci/commit/8daa59b351ffec276165da4851a387e9bd58d37f))


### Performance

* use a tenth of the memory and build with xlc rc.32 and std v2.3.4 ([072be54](https://github.com/hsrcpay/izci/commit/072be54982644bcd767433a70548a9f467360803))

## [0.7.0](https://github.com/hsrcpay/izci/compare/v0.6.0...v0.7.0) (2026-12-26)


### Features

* alerts with webhook and Slack notifications ([#14](https://github.com/hsrcpay/izci/issues/14)) ([8f08c09](https://github.com/hsrcpay/izci/commit/8f08c09e969dd9ac0d9cd1a55ff8fa2353313493))

## [0.6.0](https://github.com/hsrcpay/izci/compare/v0.5.0...v0.6.0) (2026-12-26)


### Features

* metrics screen in the dashboard ([#12](https://github.com/hsrcpay/izci/issues/12)) ([a033b20](https://github.com/hsrcpay/izci/commit/a033b2013d758088a7b91c2526b6650dad8c90ca))

## [0.5.0](https://github.com/hsrcpay/izci/compare/v0.4.0...v0.5.0) (2026-12-26)


### Features

* take in, store and query metrics ([#10](https://github.com/hsrcpay/izci/issues/10)) ([7b53b80](https://github.com/hsrcpay/izci/commit/7b53b8097a476565b9673e48108c61b6aa6a7f68))

## [0.4.0](https://github.com/hsrcpay/izci/compare/v0.3.0...v0.4.0) (2026-12-26)


### Features

* trace list and waterfall in the dashboard ([#8](https://github.com/hsrcpay/izci/issues/8)) ([48fc5b5](https://github.com/hsrcpay/izci/commit/48fc5b501f475a7a344da13856e927e7e5aa3001))

## [0.3.0](https://github.com/hsrcpay/izci/compare/v0.2.0...v0.3.0) (2026-12-26)


### Features

* take in and query traces ([#6](https://github.com/hsrcpay/izci/issues/6)) ([77e6876](https://github.com/hsrcpay/izci/commit/77e6876e06f087e8626d9af532c0ca8e23708af4))

## [0.2.0](https://github.com/hsrcpay/izci/compare/v0.1.0...v0.2.0) (2026-12-26)


### Features

* dashboard in the browser, built into the program ([#4](https://github.com/hsrcpay/izci/issues/4)) ([61bf1e0](https://github.com/hsrcpay/izci/commit/61bf1e03b7f2aa185382cabde7000999e7fda69a))
* dashboard users with a password and login sessions ([#3](https://github.com/hsrcpay/izci/issues/3)) ([bcab6ee](https://github.com/hsrcpay/izci/commit/bcab6eef409848b107e38269714b87fdaff6f8c5))

## 0.1.0 (2026-12-26)


### Features

* take in, store and search logs ([#1](https://github.com/hsrcpay/izci/issues/1)) ([9cd11ca](https://github.com/hsrcpay/izci/commit/9cd11cae577c04fe6289f2bef76a0d09cdce1c23))
