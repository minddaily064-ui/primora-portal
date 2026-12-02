# Primora Research Portal

Student research portal for the Constellation and North Star tiers. It runs entirely on free tiers.

- **Students:** a module player (lessons, worked examples, activities, resources), a submission editor with autosave and file uploads, the AI and Human Help Disclosure, feedback history, star progress, and the Compass AI coach.
- **Reviewers:** a review queue, student profiles, and a grading workspace (rubric levels, suggested stars, version diff, process evidence, Compass log).
- **Admins:** people management (create logins, bulk CSV, reset passwords, promote tiers, assign reviewers), a curriculum editor (add tiers and modules without code), safeguarding alerts, settings and an audit log.

Start with **DEPLOY.md**.

| Path | Contents |
|---|---|
| web/ | The website (static, no build step). Brand colours are in web/css/theme.css; the logo is web/assets/logo.svg |
| db/ | Database: schema.sql, storage.sql, seed_content.sql (all modules), bootstrap_admin.sql |
| supabase/functions/ | Edge functions: admin-users (create logins, reset passwords) and copilot (Compass) |
| scripts/import_content.py | Rebuilds seed_content.sql from the module Markdown |
| dev/ | Local Supabase stand-in for testing only |
| tests/ | Playwright tests: student, reviewer, admin, full journey, security |
| .github/workflows/keepalive.yml | Free ping that keeps Supabase from pausing |
