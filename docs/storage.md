# How data is stored

The store is a set of named objects, on a disk (one file each) or in a bucket (one S3 object each). Both work the same way.

| Folder | Objects |
|---|---|
| `journal/<n>` | what came in at about the same time: the rows of each request as a small segment |
| `segments/<time>-<random>` | the rows of one stream and one day, as an [xl-column](https://github.com/hasirciogluhq/xl-column) segment |
| `catalog/<version>` | JSON with every segment, the first journal entry that still counts, the API keys, the dashboard users and their sessions, the alerts and what has fired |
| `alerts/<turn>` | on a shared bucket: which server checked the alerts in a turn |
| `damaged/<n>` | copies of journal entries that could not be read |

No object is ever changed. Numbers have 20 digits, so that names sort like them.

## Writing

1. The thread of a request turns its records into a segment in memory, ordered by time.
2. The journal writer waits `--flush-interval` for further requests and writes them all as the next entry. On a disk the file and its
   directory are synced; on S3 the PUT has returned.
3. Every one of these requests is answered. Its rows can be found from now on; queries read them from memory.

An entry is made with "create only if it does not exist" (`If-None-Match: *` on S3). When another server took the number, the writer reads
that entry and takes the next one.

## Upkeep

Every 5 seconds one thread looks for work:

- The journal moves into segments when it takes 2 MiB of memory, has 2000 requests or something 5 minutes old.
- 10 segments of about one size, of one stream and day, become one, up to about 4 MiB. A merge builds the segment in memory.
- Segments whose last row is older than the retention leave the catalog.
- What left the catalog is deleted after 2 minutes on a disk and after an hour on S3, because a query or another server may still read it.
- Every 6 hours, segments that no catalog names and that are 3 hours old are deleted.

A change writes the next catalog version, again only if it does not exist. The highest version counts.

## At the end

`SIGTERM` and `SIGINT` end the server: it takes no new connections, answers the requests it has (10 seconds at most), moves the journal
into segments (10 seconds at most) and exits with 0. A platform that replaces the server should wait 30 seconds before it kills it. When
the journal is not moved in time, nothing is lost: the next start reads it.

## After a crash

The server reads the newest catalog and the journal entries from its `journalFrom` on. A journal entry has a checksum; one that is
damaged is copied to `damaged/`, reported in the log and passed over. Segments whose catalog was never written are orphans.

`test/e2e.py` kills the server under load three times, on a disk and on S3, and looks for the acknowledged records.

## One directory, one bucket

A data directory belongs to one process, which holds a lock on `lock`. A second one waits 30 seconds for it, which covers a deploy that
starts the new process first.

Several servers may write to one bucket. The rows another server has taken in are found once they are in segments, up to 6 minutes later.
A server that checks [alerts](alerts.md) reads the others' journal entries before each check, so it finds them sooner.

The bucket must honour `If-None-Match: *` when several writers race. At its start the server lets 8 of them race and does not start
unless exactly one wins. This finds a service that ignores the header; one that fails only now and then may pass.

## Memory

The server has a heap of its own (`src/memory.xl`) that gives free memory back to the system. With a few requests a second it takes 5 to
10 MB; a merge, a large query and a login with a password (32 MiB for scrypt) take more for a moment. Footers of segments are kept up to
1 MiB.

## Columns

A field has one column for each type it was sent with, up to 256 columns in a segment. Further fields are kept as JSON in the column
`_rest`; they can be searched, only slower. `trace_id`, `span_id` and `request_id` have bloom filters, so that a search for one id skips
most segments.

## Not built

- A cache of S3 objects on the disk.
- Other servers' rows before they are in segments.
- One query on several threads. `--query-threads` runs that many queries side by side.
