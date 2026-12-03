# override-on-label: The override label takes effect when it is added

- 2026-12-03T16:13:41.720Z check: red (a workflow written by gmod setup for GitHub triggers on labeled pull requests; with gmod-override on a pull request whose head already failed review, the action checks that head again instead of skipping it, and reads the labels from the pull request itself; without the label, or when the head's review didn't fail, an already-checked head is still skipped as today)
- 2026-12-03T16:15:11.102Z check: green
- 2026-12-03T16:15:15.405Z dev@soundheart.io: Found running keep #11: a gmod-override added after a failed review could never apply. The setup-written GitHub workflow had no labeled trigger, a re-run replays the event from before the label, and any new event skipped the head as already checked. Now the action reads labels from GET /pulls/<n>, and re-checks a head whose gate passed and review failed when it carries the label. A failed gate is never overridden.
- 2026-12-03T16:16:50.270Z check: green
- 2026-12-03T16:17:01.136Z dev@soundheart.io: The gate refused the first commit: a CI file (.github/workflows/gmod.yml) has to travel alone. I took the workflow edit back out. gmod's own workflow gets `labeled` in ci-gmod-1-11-1, which already changes that file alone; setup-written workflows get it from this job.
