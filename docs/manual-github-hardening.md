# Manual GitHub hardening (founder steps — Wave 2 item 11)

Muse's GitHub App cannot push `.github/workflows/**` (no Workflows
permission) and cannot change repository/environment settings. The steps
below are exact founder actions in the GitHub UI. Nothing here needs a
secret value pasted into chat; secrets are typed only into GitHub's own
secret fields.

## 1. Protect the production environment

GitHub → `hosamhosaam5-ops/atlas-worker` → **Settings → Environments**:

1. Open (or create) the environment used by the deploy workflows
   (`production` if present; otherwise create it and add
   `environment: production` to the deploy jobs later — that edit is a
   workflow-file change, so it is manual too).
2. **Required reviewers:** add yourself. Every deployment then waits for
   your explicit approval in the Actions run.
3. **Deployment branches:** choose **Selected branches** and allow only
   `main`.
4. Move deploy-time secrets (Cloudflare API token etc.) from
   **Settings → Secrets and variables → Actions** (repository secrets)
   into this environment's secrets, then delete the repository copies.
   Environment secrets are only exposed to jobs that declare the
   environment, after reviewer approval.

## 2. Branch protection on `main`

Settings → **Branches → Add branch protection rule** (or Rulesets):

- Branch name pattern: `main`
- Require a pull request before merging (approvals: 0 is fine for a solo
  founder; the point is no direct pushes).
- Require status checks to pass: `ATLAS tests` and `ATLAS CI`.
- Block force pushes; restrict deletions.

## 3. Workflow reduction (35 workflows today)

Settings → **Actions → General**:

- **Actions permissions:** "Allow select actions" if you want an allowlist;
  at minimum keep the default and review third-party actions.
- **Workflow permissions:** set to **Read repository contents permission**
  (least privilege); workflows that need write must declare it per-job.

Then, in **Actions** tab, disable (⋯ → Disable workflow) one-off workflows
that have served their purpose instead of deleting history, e.g. the
`d1-apply-0006`, `d1-mark-stale`, `d1-rollback-stale`, trial/cleanup and
probe workflows once their evidence is recorded in
`docs/migrations-state.md`. Keep: `atlas-tests`, `ci`, `production-deploy`,
`atlas-worker-deploy`, and `d1-backup`. The planned Telegram failure-alert
workflow is **cancelled** (founder order 2026-12-15: Telegram cancelled,
Muse appointed CEO/developer, founder channel = Muse chat) — do not
create it and do not add Telegram repository secrets.

## 4. What Wave 2 did NOT change

- No workflow file was added, edited, or deleted by Wave 2.
- No secret was created, read, or rotated.
- Deploy remains founder-triggered (see STATUS.md → Deploy).
