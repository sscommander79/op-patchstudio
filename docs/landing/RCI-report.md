# RCI: self-hosted macOS visual runner

Evidence collected on 2026-12-10 UTC. **STOP: visual acceptance is not established.**
The runner is installed and online, but the first Mac job timed out during Chromium
installation before any visual tests ran. The lead-selected verification run is still
in progress. No tests or baselines were changed, no cache was removed, and no local
Playwright suite was invoked by the implementation agent.

## Workflow change

Repository: `sscommander79/op-patchstudio`; branch: `harness/studio-landing`.
Workflow commit: `9f43d6c5e73f873934382f8531c180f77da4cc3f`.
The lead subsequently committed and pushed `6e883f74c94ea86b71579a8ee0f3118a1a688cbe`.
Both commits are preserved.

```diff
   macos-visual:
-    runs-on: macos-15
+    # Use the owner's macOS ARM64 runner for the macOS Chromium baselines.
+    # Exclude scheduled runs and pull requests from external forks from this Mac.
+    if: github.event_name != 'schedule' && (github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository)
+    runs-on: [self-hosted, macOS, ARM64, opps-visual]
     timeout-minutes: 25
```

The rest of this job and every other job are unchanged. Exact-content comparison
against the starting workflow confirmed that scope. Both
`npx prettier --check .github/workflows/quality.yml` and `git diff --check` passed.

## Runner and service

- Version: **2.338.2**, confirmed with `./bin/Runner.Listener --version`.
- Official release: [actions/runner v2.338.2](https://github.com/actions/runner/releases/tag/v2.338.2).
- Package: `actions-runner-osx-arm64-2.338.2.tar.gz`.
- SHA-256 verified: **yes**, before extraction, against GitHub's published release
  checksum and asset digest:
  `25a065af409ffa317ab4d5a3b614dd15fc9c40f2172bc1b35a1b1258e919a388`.
- Install path: `~/actions-runner-opps`; job checkout:
  `~/actions-runner-opps/_work/op-patchstudio/op-patchstudio`.
- Registration used the fork's registration-token API. The token was held only in
  a shell variable, passed to `config.sh`, and unset; its value was not printed or
  written by the agent.
- Configured URL: `https://github.com/sscommander79/op-patchstudio`.
- Configured name: `opps-visual-mac`; custom label: `opps-visual`.
- `./svc.sh install`, `./svc.sh start`, and `./svc.sh status` succeeded without sudo.
- Service status: **Started**, PID `68498`, exit status `0` as shown by `svc.sh`.
- User LaunchAgent:
  `~/Library/LaunchAgents/actions.runner.sscommander79-op-patchstudio.opps-visual-mac.plist`.
  It starts in the user's login session; an actual reboot/login was not tested.

The repository runner API reports:

```text
id: 21
name: opps-visual-mac
status: online
busy: true
labels: self-hosted, macOS, ARM64, opps-visual
```

## Public-fork protection

The fork-contributor approval policy was set with PUT and reverified with GET at
`repos/sscommander79/op-patchstudio/actions/permissions/fork-pr-contributor-approval`:

```json
{ "approval_policy": "all_external_contributors" }
```

All external contributors require approval. API requests used explicit fork
endpoints with `GH_REPO=sscommander79/op-patchstudio` because `gh api` does not
accept `-R`; `gh run` commands used `-R sscommander79/op-patchstudio`. No upstream
repository was modified.

## Keeping the Mac awake on AC power

The initial System Settings attempt could not obtain a window. The lead explicitly
replaced that step with this per-user LaunchAgent; computer control was not retried.

File: `~/Library/LaunchAgents/com.opps.runner-awake.plist`.

```text
Label: com.opps.runner-awake
ProgramArguments: /usr/bin/caffeinate -s
RunAtLoad: true
KeepAlive: true
```

`plutil -lint` passed. It was loaded with:

```sh
launchctl bootstrap gui/$(id -u) "$HOME/Library/LaunchAgents/com.opps.runner-awake.plist"
```

`launchctl print gui/$(id -u)/com.opps.runner-awake` reports `state = running`.
The read-only `pmset -g assertions` output confirms:

```text
pid 68547(caffeinate): PreventSystemSleep named: "caffeinate command-line tool"
Details: caffeinate asserting forever
```

This prevents system sleep only while on AC power. The display can still sleep.
A closed laptop lid without an external display still sleeps. No sudo or power
management configuration writes were used.

To remove this awake agent:

```sh
launchctl bootout gui/$(id -u)/com.opps.runner-awake
rm "$HOME/Library/LaunchAgents/com.opps.runner-awake.plist"
```

## Verification and stop evidence

### First push: workflow commit 9f43d6c

[Quality run 48453559183](https://github.com/sscommander79/op-patchstudio/actions/runs/48453559183)
concluded **cancelled**. Its
[macos-visual job 148835604531](https://github.com/sscommander79/op-patchstudio/actions/runs/48453559183/job/148835604531)
was picked up by runner `opps-visual-mac`, ID `21`.

Checkout, setup-node 22, and `npm ci` passed. Chromium installation did not complete.
GitHub's check annotation states:

> The job has exceeded the maximum execution time of 25m0s

Relevant log timestamps:

```text
2026-12-10T02:05:33.2939530Z Run npx playwright install chromium
2026-12-10T02:29:48.3148040Z ##[error]The operation was canceled.
```

The job started at `02:04:35 UTC` and completed at `02:29:52 UTC`.
`npm run test:visual` and visual-diff upload were **skipped**. The required **12/12
visual pass is not verified**. No screenshot baselines were changed; the runner
checkout's tracked diff was empty when inspected. The underlying installer stall
is not diagnosed. No cache, timeout, test, or baseline workaround was attempted.

| Job                                | Job ID       | Conclusion                          |
| ---------------------------------- | ------------ | ----------------------------------- |
| macos-visual                       | 148835604531 | cancelled: job timeout before tests |
| quality-and-chromium               | 148835605050 | success                             |
| browser-regressions: Firefox       | 148835605063 | success                             |
| browser-regressions: WebKit        | 148835605036 | success                             |
| browser-regressions: Mobile Chrome | 148835605080 | success                             |
| browser-regressions: Mobile Safari | 148835604946 | success                             |
| scheduled-browser-matrix           | 148835607281 | skipped                             |

### Lead-selected verification: commit 6e883f7

The lead selected
[Quality run 48454835017](https://github.com/sscommander79/op-patchstudio/actions/runs/48454835017),
triggered by push of `6e883f74c94ea86b71579a8ee0f3118a1a688cbe`.
No additional verification push was made after that instruction.

At the reporting checkpoint:

| Job                                | Job ID       | Status / conclusion                                   |
| ---------------------------------- | ------------ | ----------------------------------------------------- |
| macos-visual                       | 148840050324 | in progress: Chromium installation on opps-visual-mac |
| quality-and-chromium               | 148840049929 | success                                               |
| browser-regressions: Firefox       | 148840050354 | success                                               |
| browser-regressions: WebKit        | 148840050413 | success                                               |
| browser-regressions: Mobile Chrome | 148840050568 | success                                               |
| browser-regressions: Mobile Safari | 148840050435 | success                                               |
| scheduled-browser-matrix           | 148840052151 | skipped                                               |

That Mac job had queued behind the first job, then was picked up automatically
by `opps-visual-mac`. It is not a verified visual pass. The failed first run remains
part of the evidence; it was not rerun or replaced by the implementation agent.

## Handoff

Runner registration, service startup, fork protection, and the AC awake assertion
are verified. End-to-end visual acceptance remains **NOT VERIFIED**. The first Mac
job's failure triggered the supplied stop condition. Only the requested reporting
deliverable is being committed and pushed after collection of this evidence; no
remediation or manual rerun is being performed. A report push can itself trigger
another normal Quality run, which is not evidence of acceptance in this report.

The integration owner must disposition the installer failure before further
diagnosis or changes. Independent security review remains with the lead; no child
delegation was started. The pre-existing untracked
`output/playwright/opxy-light-20260930/` directory was preserved. No STATUS, GRAPH,
product, test, baseline, or output files were changed by this implementation task.
