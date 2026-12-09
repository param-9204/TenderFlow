# Graph Report - Require Manage  (2026-12-09)

## Corpus Check
- 134 files · ~162,230 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: .example 2, .mmd 2, (none) 1)

## Summary
- 922 nodes · 3337 edges · 41 communities (37 shown, 4 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 14 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a9ac13fc`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- OverviewTab.tsx
- ChecklistTab.tsx
- FeasibilityTab.tsx
- TenderListPage.tsx
- package.json
- _shared/supabase.ts
- TenderFlow — Setup Guide
- TenderWorkspacePage.tsx
- StageProgress.tsx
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
- OverviewTab.tsx
- TenderFlow
- unwrap
- vercel.json
- tenders/api.ts
- date-picker.tsx
- cn
- form-controls.tsx
- Input
- useAuth
- AuthPages.tsx
- status.ts

## God Nodes (most connected - your core abstractions)
1. `Button` - 75 edges
2. `cn()` - 65 edges
3. `unwrap()` - 48 edges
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
- `AppLayout()` --calls--> `useAuth()`  [EXTRACTED]
  src/app/AppLayout.tsx → src/app/auth.tsx

## Import Cycles
- None detected.

## Communities (41 total, 4 thin omitted)

### Community 0 - "OverviewTab.tsx"
Cohesion: 0.12
Nodes (57): EmptyState(), PageHeader(), QueryView(), DataTable(), DataTableProps, Badge(), Card(), CardBody() (+49 more)

### Community 1 - "ChecklistTab.tsx"
Cohesion: 0.07
Nodes (99): ErrorState(), LoadingState(), ReasonDialog(), submit(), getPageNumbers(), Pagination(), PaginationProps, useClientPagination() (+91 more)

### Community 2 - "FeasibilityTab.tsx"
Cohesion: 0.12
Nodes (27): useConfirm(), GridTd(), GridTh(), CriterionKind, CriterionStatus, deleteCriterion(), FeasibilityAssessment, FeasibilityCriterion (+19 more)

### Community 3 - "TenderListPage.tsx"
Cohesion: 0.17
Nodes (16): TenderListPage, PAGE_SIZE_OPTIONS, useTenderDocumentCounts(), DeadlineDialog(), FILTER_KEYS, parsePage(), parsePageSize(), TenderListPage() (+8 more)

### Community 4 - "package.json"
Cohesion: 0.06
Nodes (34): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, @date-fns/tz@^1.5.0, decimal.js@^10.6.0, @hookform/resolvers@^7.0.9, lucide-react@^1.81.0, @radix-ui/react-checkbox@^1.4.1 (+26 more)

### Community 5 - "_shared/supabase.ts"
Cohesion: 0.08
Nodes (57): Invite, parse(), redirectTo(), appOrigins, corsHeaders(), DbError, dbError(), handle() (+49 more)

### Community 6 - "TenderFlow — Setup Guide"
Cohesion: 0.09
Nodes (22): 10.1 Daily reminders, 10.2 Storage cleanup (orphaned uploads), 10. Scheduled jobs, 11. Production deployment (frontend), 12. Checks, 13. Local Supabase (optional, needs Docker), 14. Troubleshooting, 15. Security checklist before go-live (+14 more)

### Community 7 - "TenderWorkspacePage.tsx"
Cohesion: 0.30
Nodes (11): TenderWorkspacePage, Tabs, TabsContent, TabsList(), TabsTrigger(), useTender(), Fact(), TABS (+3 more)

### Community 8 - "StageProgress.tsx"
Cohesion: 0.26
Nodes (17): phaseOf(), PILL_CLASS, ProgressBar(), SEG_CLASS, segmentStates(), SegState, StageIcon(), StagePanel() (+9 more)

### Community 9 - "ItemsCard.tsx"
Cohesion: 0.05
Nodes (81): decimal.js, zod, CostHead, deleteEstimateItem(), EstimateItem, estimateKeys, EstimateVersion, LINE_CATEGORIES (+73 more)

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
Nodes (18): TenderFormPage, ProgressInput, DATETIME_FIELDS, FormValues, optionalNumber, schema, short, TabProps (+10 more)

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

### Community 29 - "OverviewTab.tsx"
Cohesion: 0.20
Nodes (13): useAssignments(), AssignDialog(), Detail(), DetailGroup(), IconType, KeyFact(), PortalLink(), PRIORITY_TONE (+5 more)

### Community 30 - "TenderFlow"
Cohesion: 0.18
Nodes (11): Deploy, Edge Functions, `.env`: React app, Environment files, Folder structure, Run locally, Scripts, Security rules (+3 more)

### Community 31 - "unwrap"
Cohesion: 0.29
Nodes (7): saveChecklistItem(), saveTerms(), useEstimateVersions(), useVersionContent(), useFeasibilityDecisions(), useDeadlineHistory(), unwrap()

### Community 33 - "tenders/api.ts"
Cohesion: 0.17
Nodes (14): applyFilters(), fetchTendersForExport(), Filterable, SearchHit, SORT_COLUMN, SORTABLE, TenderFilters, tenderKeys (+6 more)

### Community 34 - "date-picker.tsx"
Cohesion: 0.15
Nodes (18): date-fns@^4.4.0, @radix-ui/react-popover@^1.3.1, react-day-picker@^10.0.2, date-fns, @radix-ui/react-popover, react-day-picker, BaseProps, calendarClasses (+10 more)

### Community 35 - "cn"
Cohesion: 0.08
Nodes (43): lucide-react, react, react-router-dom, sonner, @tanstack/react-query, AppLayout(), initials(), NAV (+35 more)

### Community 36 - "form-controls.tsx"
Cohesion: 0.12
Nodes (21): @hookform/resolvers, UnsavedChangesGuard(), FormDatePicker(), Checkbox, FieldProps, FormSelect(), Label(), MultiSelect (+13 more)

### Community 38 - "Input"
Cohesion: 0.27
Nodes (9): Input, useInvalidateAccess(), AccessOption(), inviteSchema, InviteUserDialog(), invokeFunction(), publishableKey, supabase (+1 more)

### Community 39 - "useAuth"
Cohesion: 0.31
Nodes (8): react-hook-form, useAuth(), SettingsPage, OrganizationForm(), SettingsPage(), settingsSchema, SettingsValues, zName()

### Community 40 - "AuthPages.tsx"
Cohesion: 0.27
Nodes (13): Field(), PasswordInput, AuthShell(), ChangePasswordPage(), ForgotPasswordPage(), LoginPage(), loginSchema, NewPasswordForm() (+5 more)

### Community 41 - "status.ts"
Cohesion: 0.21
Nodes (11): StatusBadge(), Tone, useTenderPicks(), TenderPicker(), DANGER, INFO, STATUS_HELP, STATUS_LABEL (+3 more)

## Knowledge Gaps
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `rpc()` connect `ChecklistTab.tsx` to `OverviewTab.tsx`, `FeasibilityTab.tsx`, `cn`, `Input`, `AuthPages.tsx`, `ItemsCard.tsx`, `TenderFormPage.tsx`, `TenderFlow — Architecture (Phase 0)`, `OverviewTab.tsx`, `TenderFlow`?**
  _High betweenness centrality (0.148) - this node is a cross-community bridge._
- **Should `OverviewTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.11884057971014493 - nodes in this community are weakly interconnected._
- **Why does `TenderFlow — Architecture (Phase 0)` connect `TenderFlow — Architecture (Phase 0)` to `TenderFlow: end-to-end flow`?**
  _High betweenness centrality (0.097) - this node is a cross-community bridge._
- **Should `ChecklistTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06638865721434528 - nodes in this community are weakly interconnected._
- **Why does `4. Key decisions` connect `TenderFlow — Architecture (Phase 0)` to `ChecklistTab.tsx`?**
  _High betweenness centrality (0.096) - this node is a cross-community bridge._
- **Should `FeasibilityTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.11693548387096774 - nodes in this community are weakly interconnected._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.058823529411764705 - nodes in this community are weakly interconnected._