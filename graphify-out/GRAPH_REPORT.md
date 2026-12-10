# Graph Report - Require Manage  (2026-12-10)

## Corpus Check
- 147 files · ~172,635 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: .example 2, .mmd 2, (none) 1)

## Summary
- 954 nodes · 3614 edges · 37 communities (33 shown, 4 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 15 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `953bb4f8`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- FeasibilityTab.tsx
- ChecklistTab.tsx
- useAuth
- OverviewTab.tsx
- package.json
- _shared/supabase.ts
- TenderFlow — Setup Guide
- TenderListPage.tsx
- TenderWorkspacePage.tsx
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
- StageProgress.tsx
- TenderFlow
- SubmittedTab.tsx
- vercel.json
- tender.ts
- date-picker.tsx
- tenders/api.ts
- status.ts

## God Nodes (most connected - your core abstractions)
1. `Button` - 80 edges
2. `cn()` - 69 edges
3. `useAuth()` - 50 edges
4. `unwrap()` - 50 edges
5. `Card()` - 49 edges
6. `react` - 48 edges
7. `useProfiles()` - 41 edges
8. `useAction()` - 40 edges
9. `rpc()` - 39 edges
10. `CardHeader()` - 38 edges

## Surprising Connections (you probably didn't know these)
- `4. Key decisions` --references--> `rpc()`  [INFERRED]
  docs/architecture.md → src/lib/supabase.ts
- `Stack` --references--> `rpc()`  [INFERRED]
  README.md → src/lib/supabase.ts
- `7.1 S3 / MinIO` --references--> `getDownloadUrls()`  [INFERRED]
  TenderFlow_Build_Spec.md → src/lib/fileService.ts
- `7.1 S3 / MinIO` --references--> `getDownloadUrl()`  [INFERRED]
  TenderFlow_Build_Spec.md → src/lib/fileService.ts
- `TenderPick` --references--> `OverallStatus`  [EXTRACTED]
  src/features/users/api.ts → src/types/tender.ts

## Import Cycles
- None detected.

## Communities (37 total, 4 thin omitted)

### Community 0 - "FeasibilityTab.tsx"
Cohesion: 0.13
Nodes (25): @tanstack/react-query, GridTd(), GridTh(), CriterionKind, CriterionStatus, deleteCriterion(), FeasibilityAssessment, FeasibilityCriterion (+17 more)

### Community 1 - "ChecklistTab.tsx"
Cohesion: 0.08
Nodes (85): EmptyState(), QueryView(), DataTable(), DataTableProps, getPageNumbers(), Pagination(), PaginationProps, useClientPagination() (+77 more)

### Community 2 - "useAuth"
Cohesion: 0.07
Nodes (47): react-router-dom, initials(), NAV, AuthContext, AuthProvider(), AuthState, DEACTIVATED_ACCOUNT_MESSAGE, RequireAuth() (+39 more)

### Community 3 - "OverviewTab.tsx"
Cohesion: 0.07
Nodes (89): @hookform/resolvers, react-hook-form, zod, AppLayout(), useAuth(), PageHeader(), ReasonDialog(), Button (+81 more)

### Community 4 - "package.json"
Cohesion: 0.06
Nodes (34): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, @date-fns/tz@^1.5.0, decimal.js@^10.6.0, @hookform/resolvers@^7.0.9, lucide-react@^1.81.0, @radix-ui/react-checkbox@^1.4.1 (+26 more)

### Community 5 - "_shared/supabase.ts"
Cohesion: 0.07
Nodes (59): Invite, INVITE_ROLES, InviteRole, parse(), redirectTo(), appOrigins, corsHeaders(), DbError (+51 more)

### Community 6 - "TenderFlow — Setup Guide"
Cohesion: 0.09
Nodes (22): 10.1 Daily reminders, 10.2 Storage cleanup (orphaned uploads), 10. Scheduled jobs, 11. Production deployment (frontend), 12. Checks, 13. Local Supabase (optional, needs Docker), 14. Troubleshooting, 15. Security checklist before go-live (+14 more)

### Community 7 - "TenderListPage.tsx"
Cohesion: 0.16
Nodes (19): PAGE_SIZE_OPTIONS, Attention(), PIPELINE, Summary, TenderDocsCell(), DeadlineCell(), FILTER_KEYS, parsePage() (+11 more)

### Community 8 - "TenderWorkspacePage.tsx"
Cohesion: 0.22
Nodes (15): DialogProps, Tabs, TabsContent, TabsList(), TabsTrigger(), tones, TenderDocumentsStrip(), useTender() (+7 more)

### Community 9 - "ItemsCard.tsx"
Cohesion: 0.05
Nodes (83): decimal.js, CostHead, deleteEstimateItem(), EstimateItem, estimateKeys, EstimateVersion, LINE_CATEGORIES, LINE_CATEGORY_LABELS (+75 more)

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
Cohesion: 0.20
Nodes (11): DATETIME_FIELDS, FormValues, optionalNumber, schema, short, toForm(), toPayload(), isoToLocalInput() (+3 more)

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

### Community 29 - "StageProgress.tsx"
Cohesion: 0.26
Nodes (15): phaseOf(), PILL_CLASS, ProgressBar(), SEG_CLASS, segmentStates(), SegState, StageIcon(), StagePanel() (+7 more)

### Community 30 - "TenderFlow"
Cohesion: 0.18
Nodes (11): Deploy, Edge Functions, `.env`: React app, Environment files, Folder structure, Run locally, Scripts, Security rules (+3 more)

### Community 31 - "SubmittedTab.tsx"
Cohesion: 0.07
Nodes (63): lucide-react, react, sonner, isChunkLoadError(), RouteError(), ErrorState(), Forbidden(), LoadingState() (+55 more)

### Community 33 - "tender.ts"
Cohesion: 0.16
Nodes (13): ProgressInput, ACTIVE_STATUSES, EDIT_WINDOW, EditableStage, CATEGORIES, CATEGORY_LABELS, DocumentVersion, OVERALL_STATUSES (+5 more)

### Community 34 - "date-picker.tsx"
Cohesion: 0.15
Nodes (18): date-fns@^4.4.0, @radix-ui/react-popover@^1.3.1, react-day-picker@^10.0.2, date-fns, @radix-ui/react-popover, react-day-picker, BaseProps, calendarClasses (+10 more)

### Community 35 - "tenders/api.ts"
Cohesion: 0.16
Nodes (16): applyFilters(), applySort(), DEFAULT_SORT, fetchTendersForExport(), Filterable, SearchHit, SORT_COLUMN, SORTABLE (+8 more)

### Community 36 - "status.ts"
Cohesion: 0.25
Nodes (7): Tone, DANGER, INFO, STATUS_HELP, STATUS_LABEL, SUCCESS, WARNING

## Knowledge Gaps
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `rpc()` connect `ChecklistTab.tsx` to `FeasibilityTab.tsx`, `useAuth`, `OverviewTab.tsx`, `TenderListPage.tsx`, `ItemsCard.tsx`, `TenderFormPage.tsx`, `TenderFlow — Architecture (Phase 0)`, `TenderFlow`, `SubmittedTab.tsx`?**
  _High betweenness centrality (0.141) - this node is a cross-community bridge._
- **Should `FeasibilityTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.12698412698412698 - nodes in this community are weakly interconnected._
- **Why does `TenderFlow — Architecture (Phase 0)` connect `TenderFlow — Architecture (Phase 0)` to `TenderFlow: end-to-end flow`?**
  _High betweenness centrality (0.091) - this node is a cross-community bridge._
- **Should `ChecklistTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.08486842105263158 - nodes in this community are weakly interconnected._
- **Why does `4. Key decisions` connect `TenderFlow — Architecture (Phase 0)` to `ChecklistTab.tsx`?**
  _High betweenness centrality (0.091) - this node is a cross-community bridge._
- **Should `useAuth` be split into smaller, more focused modules?**
  _Cohesion score 0.07320024198427103 - nodes in this community are weakly interconnected._
- **Should `OverviewTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07067618076792388 - nodes in this community are weakly interconnected._