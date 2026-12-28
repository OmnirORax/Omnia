# Infrastructure and backend

Read `docs/DEPLOYMENT.md` before changing hosting, workflows or backend integration. It contains historical context; inspect current workflows, code and hosted state rather than treating the original V2 shell description as current.

- Preserve existing Cloudflare Access protection and Supabase authorization boundaries. No secrets, workspace data or local environment files in commits/builds. Production merge/publish requires task-specific authorization.
- No required V1 authored-content migration. Do not introduce data owners or backend clients merely to preserve V1 shapes; inspect and reuse current owners (including `src/backend/`, `src/cloud/`, `functions/` and `supabase/`) as relevant. V2 now has backend/workspace implementation, unlike the original shell.
- Before backend changes, inspect actual hosted state, historical/applied migrations and current contracts. Never reset the deployed database or blindly replay the archive.
- Do not advance the historical archive/tag or restore V1 workflows indiscriminately.
