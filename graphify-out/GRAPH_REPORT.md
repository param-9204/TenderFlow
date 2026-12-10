# Graph Report - Require Manage  (2026-12-10)

## Corpus Check
- 138 files · ~165,284 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: .example 2, .mmd 2, (none) 1)

## Summary
- 916 nodes · 3343 edges · 36 communities (32 shown, 4 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 14 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `4a6768a6`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ItemsCard.tsx
- OverviewTab.tsx
- FeasibilityTab.tsx
- TenderListPage.tsx
- package.json
- _shared/supabase.ts
- TenderFlow — Setup Guide
- useAuth
- ChecklistItemDialog.tsx
- ItemsCard.tsx
- compilerOptions
- TenderFlow_Build_Spec.md
- 3. Roles and permissions
- deno-shim.d.ts
- compilerOptions
- 15. Phases
- 4. Tender workflow
- TenderFormPage.tsx
- scripts
- vite.config.ts
- bootstrap-super-admin.mjs
- deno.json
- 5. Status engine
- 1. Build rules
- vite-env.d.ts
- TenderFlow: end-to-end flow
- TenderFlow — Architecture (Phase 0)
- devDependencies
- CLAUDE.md
- Input
- TenderFlow
- ChecklistTab.tsx
- vercel.json
- date-picker.tsx
- form-controls.tsx
- react

## God Nodes (most connected - your core abstractions)
1. `Button` - 75 edges
2. `cn()` - 67 edges
3. `unwrap()` - 47 edges
4. `Card()` - 46 edges
5. `react` - 45 edges
6. `useAuth()` - 45 edges
7. `rpc()` - 41 edges
8. `useProfiles()` - 37 edges
9. `TenderListPage()` - 36 edges
10. `fmtDateTime()` - 36 edges

## Surprising Connections (you probably didn't know these)
- `4. Key decisions` --references--> `rpc()`  [INFERRED]
  docs/architecture.md → src/lib/supabase.ts
- `Stack` --references--> `rpc()`  [INFERRED]
  README.md → src/lib/supabase.ts
- `7.1 S3 / MinIO` --references--> `getDownloadUrls()`  [INFERRED]
  TenderFlow_Build_Spec.md → src/lib/fileService.ts
- `7.1 S3 / MinIO` --references--> `getDownloadUrl()`  [INFERRED]
  TenderFlow_Build_Spec.md → src/lib/fileService.ts
- `saveTerms()` --calls--> `unwrap()`  [EXTRACTED]
  src/features/estimation/api.ts → src/lib/supabase.ts

## Import Cycles
- None detected.

## Communities (36 total, 4 thin omitted)

### Community 0 - "ItemsCard.tsx"
Cohesion: 0.16
Nodes (19): deleteEstimateItem(), DECIMAL_FIELDS, ItemDialog(), ItemsCard(), itemSchema, ItemValues, pct, Preview() (+11 more)

### Community 1 - "OverviewTab.tsx"
Cohesion: 0.08
Nodes (94): @tanstack/react-query, useAuth(), EmptyState(), ErrorState(), PageHeader(), QueryView(), DataTable(), DataTableProps (+86 more)

### Community 2 - "FeasibilityTab.tsx"
Cohesion: 0.05
Nodes (67): react-router-dom, AppLayout(), initials(), NAV, AuthContext, AuthProvider(), AuthState, RequireAuth() (+59 more)

### Community 3 - "TenderListPage.tsx"
Cohesion: 0.06
Nodes (56): PAGE_SIZE_OPTIONS, phaseOf(), PILL_CLASS, ProgressBar(), ProgressInput, SEG_CLASS, segmentStates(), SegState (+48 more)

### Community 4 - "package.json"
Cohesion: 0.06
Nodes (34): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, @date-fns/tz@^1.5.0, decimal.js@^10.6.0, @hookform/resolvers@^7.0.9, lucide-react@^1.81.0, @radix-ui/react-checkbox@^1.4.1 (+26 more)

### Community 5 - "_shared/supabase.ts"
Cohesion: 0.08
Nodes (57): Invite, parse(), redirectTo(), appOrigins, corsHeaders(), DbError, dbError(), handle() (+49 more)

### Community 6 - "TenderFlow — Setup Guide"
Cohesion: 0.09
Nodes (22): 10.1 Daily reminders, 10.2 Storage cleanup (orphaned uploads), 10. Scheduled jobs, 11. Production deployment (frontend), 12. Checks, 13. Local Supabase (optional, needs Docker), 14. Troubleshooting, 15. Security checklist before go-live (+14 more)

### Community 7 - "useAuth"
Cohesion: 0.17
Nodes (19): react-hook-form, Field(), FieldProps, Label(), MultiSelectProps, PasswordInput, SelectOption, SelectProps (+11 more)

### Community 8 - "ChecklistItemDialog.tsx"
Cohesion: 0.19
Nodes (15): useConfirm(), FormSelect(), Textarea, Dialog(), deleteChecklistItem(), docCategoryOptions(), saveChecklistItem(), ChecklistItemDialog() (+7 more)

### Community 9 - "ItemsCard.tsx"
Cohesion: 0.08
Nodes (54): decimal.js, CostHead, EstimateItem, estimateKeys, EstimateVersion, LINE_CATEGORIES, LINE_CATEGORY_LABELS, LineCategory (+46 more)

### Community 10 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleResolution, noEmit (+10 more)

### Community 11 - "TenderFlow_Build_Spec.md"
Cohesion: 0.10
Nodes (19): 10. Security, 11. Notifications, 12. Audit, 13. UX, 14. Business rules and edge cases, 16. Testing, 17. Out of scope (v1), 18. Decisions to confirm (+11 more)

### Community 12 - "3. Roles and permissions"
Cohesion: 0.13
Nodes (15): 3.1 Permission format, 3.2 Modules, 3.3 Default roles, 3.4 System role rules, 3.5 Custom roles, 3.6 Hard rules (enforced regardless of role config), 3.7 Screens, 3.8 Super Admin bootstrap (+7 more)

### Community 13 - "deno-shim.d.ts"
Cohesion: 0.13
Nodes (11): @supabase/supabase-js@^2.119.2, @aws-sdk/client-s3@^3.1178.0, @aws-sdk/s3-request-presigner@^3.1178.0, @aws-sdk/client-s3, @aws-sdk/s3-request-presigner, @supabase/supabase-js, Deno, Env (+3 more)

### Community 14 - "compilerOptions"
Cohesion: 0.15
Nodes (12): compilerOptions, allowImportingTsExtensions, isolatedModules, lib, module, moduleResolution, noEmit, skipLibCheck (+4 more)

### Community 15 - "15. Phases"
Cohesion: 0.15
Nodes (13): 15. Phases, Phase 0 — Architecture (no app code), Phase 10 — Reports and hardening, Phase 1 — Foundation, Phase 2 — Intake and screening, Phase 3 — Feasibility and risk, Phase 4 — Estimation, Phase 5 — Approvals (+5 more)

### Community 16 - "4. Tender workflow"
Cohesion: 0.20
Nodes (10): 4. Tender workflow, Stage 1 — Intake, Stage 2 — Feasibility, Stage 3 — Estimation & quotation, Stage 4 — Approval, Stage 5 — Documents & checklist, Stage 6 — Automatic check, Stage 7 — Final review (+2 more)

### Community 17 - "TenderFormPage.tsx"
Cohesion: 0.14
Nodes (17): sonner, QueryLike, ReasonDialogProps, FormDatePicker(), FormDateTimePicker(), MultiSelect, DATETIME_FIELDS, FormValues (+9 more)

### Community 18 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, build, dev, docs:diagrams, lint, preview, seed:admin:local, seed:admin:remote (+3 more)

### Community 19 - "vite.config.ts"
Cohesion: 0.25
Nodes (6): @tailwindcss/vite@^4.3.5, vite@^8.4.0, @vitejs/plugin-react@^6.3.0, @tailwindcss/vite, vite, @vitejs/plugin-react

### Community 21 - "deno.json"
Cohesion: 0.33
Nodes (5): compilerOptions, strict, lint, rules, tags

### Community 22 - "5. Status engine"
Cohesion: 0.40
Nodes (5): 5. Status engine, Overall statuses, Rules, Stage statuses, Visibility

### Community 23 - "1. Build rules"
Cohesion: 0.50
Nodes (4): 1. Build rules, Engineering rules, Scope, Stack

### Community 25 - "TenderFlow: end-to-end flow"
Cohesion: 0.24
Nodes (6): Access, Database files, Estimate lines, Step by step, TenderFlow: end-to-end flow, What the system blocks

### Community 26 - "TenderFlow — Architecture (Phase 0)"
Cohesion: 0.18
Nodes (11): 10. Defaults assumed (spec section 18), 1. Repository layout, 2. Page map, 3. Data model (ERD summary), 4. Key decisions, 5. Overall status transitions, 6. Stage keys, 7. RLS pattern (+3 more)

### Community 27 - "devDependencies"
Cohesion: 0.08
Nodes (37): devDependencies, eslint@^10.15.0, @eslint/js@^10.0.1, eslint-plugin-react-hooks@^7.1.1, eslint-plugin-react-refresh@^0.5.8, globals@^17.14.0, jsdom@^31.0.1, tailwindcss@^4.3.5 (+29 more)

### Community 29 - "Input"
Cohesion: 0.32
Nodes (11): Checkbox, Input, AssignForm(), useInvalidateAccess(), useTenderPicks(), AccessOption(), inviteSchema, InviteUserDialog() (+3 more)

### Community 30 - "TenderFlow"
Cohesion: 0.18
Nodes (11): Deploy, Edge Functions, `.env`: React app, Environment files, Folder structure, Run locally, Scripts, Security rules (+3 more)

### Community 31 - "ChecklistTab.tsx"
Cohesion: 0.07
Nodes (87): lucide-react, react, LoadingState(), ReasonDialog(), submit(), getPageNumbers(), Pagination(), PaginationProps (+79 more)

### Community 34 - "date-picker.tsx"
Cohesion: 0.15
Nodes (17): date-fns@^4.4.0, @radix-ui/react-popover@^1.3.1, react-day-picker@^10.0.2, date-fns, @radix-ui/react-popover, react-day-picker, BaseProps, calendarClasses (+9 more)

### Community 36 - "form-controls.tsx"
Cohesion: 0.21
Nodes (11): @hookform/resolvers, zod, OrganizationForm(), SettingsPage(), settingsSchema, SettingsValues, Editing, TeamForm (+3 more)

### Community 38 - "react"
Cohesion: 0.26
Nodes (10): Button, ButtonProps, buttonVariants, ConfirmContext, ConfirmDialog(), ConfirmDialogProps, ConfirmFn, ConfirmOptions (+2 more)

## Knowledge Gaps
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `rpc()` connect `ChecklistTab.tsx` to `OverviewTab.tsx`, `FeasibilityTab.tsx`, `form-controls.tsx`, `useAuth`, `ChecklistItemDialog.tsx`, `ItemsCard.tsx`, `TenderFormPage.tsx`, `TenderFlow — Architecture (Phase 0)`, `Input`, `TenderFlow`?**
  _High betweenness centrality (0.149) - this node is a cross-community bridge._
- **Should `OverviewTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07680151706700379 - nodes in this community are weakly interconnected._
- **Why does `TenderFlow — Architecture (Phase 0)` connect `TenderFlow — Architecture (Phase 0)` to `TenderFlow: end-to-end flow`?**
  _High betweenness centrality (0.098) - this node is a cross-community bridge._
- **Should `FeasibilityTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05393000573723465 - nodes in this community are weakly interconnected._
- **Why does `4. Key decisions` connect `TenderFlow — Architecture (Phase 0)` to `ChecklistTab.tsx`?**
  _High betweenness centrality (0.097) - this node is a cross-community bridge._
- **Should `TenderListPage.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06057692307692308 - nodes in this community are weakly interconnected._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.058823529411764705 - nodes in this community are weakly interconnected._