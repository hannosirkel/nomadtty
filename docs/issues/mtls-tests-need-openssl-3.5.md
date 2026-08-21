# The mTLS tests cannot pass on the CI runner

`specs/session-manager-tls.spec.js` builds an expired client certificate with:

```
openssl x509 -req ... -not_before 20200101000000Z -not_after 20200102000000Z
```

`-not_before` and `-not_after` were added in **OpenSSL 3.5**. The
`ubuntu-24.04` GitHub runner ships OpenSSL 3.0.x, so the command fails, the
fixture throws, and two tests error before running:

| Test | Symptom |
| --- | --- |
| `session-manager-tls.spec.js:204` — accepts a client certificate issued by the configured CA | `Error: Command failed: openssl x509 -req ...` |
| `session-manager-tls.spec.js:324` — refuses to start in mTLS mode without certificate paths | `TypeError: Cannot read properties of undefined (reading 'cleanup')` |

Both report `(0ms)`: the failure is in the fixture, not the assertion. The
`cleanup` TypeError is the same root cause surfacing through teardown.

## Evidence

| Run | Result |
| --- | --- |
| CI, `governance/wave1`, run 32537729193 | 76 passed, 2 failed — these two |
| CI, `governance/wave0-harden`, an unrelated branch | 76 passed, 2 failed — the same two, byte-identical error |
| Local, OpenSSL 3.5.6 | both pass |

Two unrelated branches fail identically, and the only difference from a passing
local run is the OpenSSL version. `main` has no CI run of its own to compare.

## What this means

CI has been red on every pull request since the mTLS suite landed. A red CI that
is always red stops being a signal, and
[`engineering-rules.md`](../current/engineering-rules.md) forbids skipping a check
to make it green.

## Options

1. Install OpenSSL 3.5+ in the `playwright` job before running the suite.
2. Generate the expired certificate without those flags — `openssl ca` with an
   explicit `-startdate`/`-enddate` works on 3.0.
3. Pre-generate the expired certificate as a fixture file. It never changes.

Option 2 keeps the test hermetic and adds no CI step. Prefer it.

Fixing this needs an edit to `tests/` or `.github/workflows/`, both outside the
scope of the governance initiative that found it.

## Not an issue

A local run on this host also failed `android-mobile-stress.spec.js:80` and
`:253`. Both passed on CI in the same commit. Those are the PTY-redraw-timing
flake class described in `tests/README.md`, specific to a software-rendered
headless host. They are not a regression of `mistakes.md` 2026-07-29-018.
