# GoHealth web agent rules

The portal (Next.js) lives in `clinician/`; read `clinician/AGENTS.md` for the Next.js notes. The database is not here: it lives only in hannihalabi/gohealth-backend.

- Never add SQL, migrations or Edge Functions to this repository. Database changes go to gohealth-backend first.
- Call only functions listed in gohealth-backend `contracts/rpc.json`, with the listed parameter names. A change that touches both repositories uses the same branch name in both; merge backend first.
- Never change the hosted database or Supabase settings without the owner's explicit approval. Never read patient rows; tests use synthetic data.
- Only the publishable Supabase key may be used; never a service role key. Never commit secrets.
- A push to `main` deploys to production on Vercel. Work on a branch, open a PR, and make sure CI (typecheck, tests, build, backend contract) is green.
