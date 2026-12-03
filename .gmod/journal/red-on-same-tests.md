# red-on-same-tests: A red only counts on the same tests as the green

- 2026-12-03T16:42:16.990Z check: red (a red run on edited tests followed by a green on restored tests doesn't count: check says so and commit is refused; a red and a green on the same tests, with only the code changed between them, still lets the job commit)
- 2026-12-03T16:49:11.373Z check: green
- 2026-12-03T16:49:14.831Z dev@soundheart.io: Each check run now records `tests`, a hash of the job's test files (from its tests globs, tracked and untracked). A green counts as following a red only when a red with the same checks key ran on the same hash. A job without tests, and runs recorded before this change (no `tests` field), keep the old rule. A red adopted from the proof also gets the hash. The bin check hint isn't in this job's files, so a faked red reads as the existing "green, but no red was seen first", and commit's refusal names the cause: the red ran on other tests.
