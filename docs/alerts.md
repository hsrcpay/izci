# Alerts

A rule looks at one window of logs, traces or metrics, again and again. When its condition holds, the alert fires and a message goes to
its channels; when it stops, another one goes out. Administrators make rules and channels on the Alerts page or with the API
([api.md](api.md#alerts)); whoever may query sees them.

## Rules

| | |
|---|---|
| `logs` | `count` of the rows, or `sum`, `avg`, `min`, `max` of a field |
| `traces` | of the traces that started in the window: `count`, `error_count`, `error_rate` (percent), `p50`, `p95`, `p99` of their duration in ms |
| `metrics` | one metric with an aggregation of `POST /api/v1/metrics`, over the whole window as one value |

The condition is `above` or `below` a threshold, or `no_data`: nothing at all in the window. A count of nothing is 0; an average, a share
or a percentile of nothing is no value, and neither `above` nor `below` holds for it.

## States

| | |
|---|---|
| `normal` | the condition does not hold |
| `pending` | it holds, but not yet for `forSeconds` |
| `firing` | it held long enough |
| `resolved` | it fired and stopped; after an hour `normal` again |
| `error` | the last check failed, for example a query ran out of time or an aggregation does not fit the metric |
| `paused` | the rule is off |

A check that fails ends no alert: one that fires goes on firing and shows why the check failed. Changing or pausing a rule starts it
again from `normal` and ends its open incident without a message.

## Checking

Every `--alert-interval` (30 s) the server checks the rules one after another. A check is a query and counts for `--query-threads`; a
rule that finds no free thread waits for the next turn.

Where a rule stands, and what has fired (the last 500 incidents), is in the catalog, so a restart does not send a message again. The value
of the last check and the peak of an alert that fires are kept in memory only.

Several servers on one bucket share the work. For each turn the first one to create `alerts/<turn>` does it, and it reads what the others
have written to the journal before it looks. A new standing is a new version of the catalog that only one server can write, and that one
sends the message. A rule made on another server is checked within a minute.

A message goes out once or not at all: when the server stops between storing the state and sending, it is lost.

## Channels

| Kind | What is posted |
|---|---|
| `slack` | an incoming webhook of Slack: `{"text":"[FIRING] Errors in the API (critical)\nValue: 15 (fires above 5)"}` |
| `webhook` | `{"status":"firing","rule":{...},"value":15,"incident":"...","startedAt":"...","at":"..."}`; `status` is `firing`, `resolved` or `test` |

An attempt has 10 s. After no answer, a 429 or a 5xx there are two more; other answers are final. A message that did not arrive is noted
on its incident. Redirects are not followed.

The address of a channel is a secret: it is stored in the catalog, and neither the API nor the log shows more than its host. Since the
server calls whatever address it is given, one that resolves to a loopback, private, link-local or otherwise not public address is
refused. `--alert-allow-private` allows them, for a receiver in the same network.

## Not built

- Email.
- One alert for each value of a field or each series of a metric: a rule has one value.
- Silences, and repeating a message while an alert goes on.
- A preview of `p99` of traces on the form. The preview looks at windows that follow each other, so it is close to what the checks would
  have seen, not the same.
