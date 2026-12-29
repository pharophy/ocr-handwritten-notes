<!--
This repo is public. Use made-up notes in videos, screenshots and examples. Never show real notes, names, API keys or personal paths.
-->

## What this changes

<!-- Lead with the outcome: what someone can do now that they couldn't before. Then list the behavior a reviewer should check, including any change to defaults or output files. -->

## How reversible is it?

<!-- Pick one, then say exactly how to undo it. -->

- [ ] **Easy:** turn off a setting or revert this PR. Nothing else to clean up.
- [ ] **Some cleanup:** reverting leaves files or settings behind that need a manual fix.
- [ ] **Hard to undo:** it changes or deletes existing notes, or something outside this repo.

**To undo:**

**What stays behind after a revert:**

## Verification video

<!--
Show real use, not slides. The video must play right here in the PR, not behind a link or as a GIF.
- In the GitHub editor: drag the .mp4 into this box.
- From the command line: upload it, then put the returned URL alone on its own line.
    gh api -X POST "https://uploads.github.com/user-attachments/assets?name=demo.mp4&content_type=video/mp4&repository_id=$(gh api repos/{owner}/{repo} --jq .id)" -H "Content-Type: video/mp4" --input demo.mp4
  (GitHub doesn't document this endpoint. If it stops working, use the editor.)
No visible behavior to show? Say so, and show the command output that proves the change instead.
-->

**New functionality:** <!-- video of the change working -->

**Nothing else broke:** <!-- in the same video or a second one: existing behavior with the change off or unused, and the full test suite passing -->

## Test results

<!-- Paste the totals from `npm test`. List what you checked by hand, and anything you did not test. -->

- `npm test`:
- Checked by hand:
- Not tested:
