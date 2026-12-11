# Graph Report - Require Manage  (2026-12-11)

## Corpus Check
- 159 files · ~183,021 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: .example 2, .mmd 2, (none) 1)

## Summary
- 1041 nodes · 3967 edges · 42 communities (38 shown, 4 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 18 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b4aeff83`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- FeasibilityTab.tsx
- ChecklistTab.tsx
- EstimationTab.tsx
- useAction
- package.json
- _shared/supabase.ts
- TenderFlow — Setup Guide
- StageProgress.tsx
- tenders/api.ts
- cn
- compilerOptions
- TenderFlow_Build_Spec.md
- docxFixups.ts
- deno-shim.d.ts
- compilerOptions
- 15. Phases
- 4. Tender workflow
- TenderWorkspacePage.tsx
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
- useAuth
- TenderFlow
- TenderListPage.tsx
- vercel.json
- TenderFormPage.tsx
- eslint.config.js
- tender.ts
- ChecklistItemDialog.tsx
- status.ts
- ChecklistTab.tsx
- date-picker.tsx
- ItemsCard.tsx
- EstimationTab.tsx

## God Nodes (most connected - your core abstractions)
1. `Button` - 89 edges
2. `cn()` - 77 edges
3. `useAuth()` - 52 edges
4. `react` - 51 edges
5. `Card()` - 49 edges
6. `useProfiles()` - 46 edges
7. `unwrap()` - 44 edges
8. `rpc()` - 44 edges
9. `useAction()` - 44 edges
10. `DocumentsStageTab()` - 43 edges

## Surprising Connections (you probably didn't know these)
- `4. Key decisions` --references--> `rpc()`  [INFERRED]
  docs/architecture.md → src/lib/supabase.ts
- `Stack` --references--> `rpc()`  [INFERRED]
  README.md → src/lib/supabase.ts
- `12. Checks` --references--> `confirm()`  [INFERRED]
  docs/setup.md → src/features/documents/DeleteVersions.tsx
- `3.1 Permission format` --references--> `read()`  [INFERRED]
  TenderFlow_Build_Spec.md → src/features/documents/docxFixups.test.ts
- `7.1 S3 / MinIO` --references--> `getDownloadUrls()`  [INFERRED]
  TenderFlow_Build_Spec.md → src/lib/fileService.ts

## Import Cycles
- None detected.

## Communities (42 total, 4 thin omitted)

### Community 0 - "FeasibilityTab.tsx"
Cohesion: 0.10
Nodes (32): deleteChecklistItem(), saveChecklistItem(), saveTerms(), CriterionKind, CriterionStatus, deleteCriteria(), deleteCriterion(), FeasibilityAssessment (+24 more)

### Community 1 - "ChecklistTab.tsx"
Cohesion: 0.06
Nodes (90): jszip, lucide-react, react, @tanstack/react-query, isChunkLoadError(), RouteError(), ErrorState(), LoadingState() (+82 more)

### Community 2 - "EstimationTab.tsx"
Cohesion: 0.07
Nodes (59): decimal.js, CostHead, deleteEstimateItem(), EstimateItem, estimateKeys, EstimateVersion, LINE_CATEGORIES, LINE_CATEGORY_LABELS (+51 more)

### Community 3 - "useAction"
Cohesion: 0.21
Nodes (20): ReasonDialog(), useConfirm(), FormDatePicker(), Field(), FormSelect(), Input, Textarea, Dialog() (+12 more)

### Community 4 - "package.json"
Cohesion: 0.06
Nodes (43): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, @date-fns/tz@^1.5.0, decimal.js@^10.6.0, docx-preview@^0.4.1, @hookform/resolvers@^7.0.9, jszip@^3.10.2 (+35 more)

### Community 5 - "_shared/supabase.ts"
Cohesion: 0.07
Nodes (59): Invite, INVITE_ROLES, InviteRole, parse(), redirectTo(), appOrigins, corsHeaders(), DbError (+51 more)

### Community 6 - "TenderFlow — Setup Guide"
Cohesion: 0.10
Nodes (21): 10.1 Daily reminders, 10.2 Storage cleanup (orphaned uploads), 10. Scheduled jobs, 11. Production deployment (frontend), 13. Local Supabase (optional, needs Docker), 14. Troubleshooting, 15. Security checklist before go-live, 1. Prerequisites (+13 more)

### Community 7 - "StageProgress.tsx"
Cohesion: 0.26
Nodes (15): phaseOf(), PILL_CLASS, ProgressBar(), SEG_CLASS, segmentStates(), SegState, StageIcon(), StagePanel() (+7 more)

### Community 8 - "tenders/api.ts"
Cohesion: 0.17
Nodes (15): applyFilters(), applySort(), DEFAULT_SORT, fetchTendersForExport(), Filterable, SearchHit, SORT_COLUMN, SORTABLE (+7 more)

### Community 9 - "cn"
Cohesion: 0.17
Nodes (18): Checkbox, FieldProps, Label(), MultiSelectProps, SelectOption, SelectProps, GridTd(), GridTh() (+10 more)

### Community 10 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleResolution, noEmit (+10 more)

### Community 11 - "TenderFlow_Build_Spec.md"
Cohesion: 0.10
Nodes (19): 10. Security, 11. Notifications, 12. Audit, 13. UX, 14. Business rules and edge cases, 16. Testing, 17. Out of scope (v1), 18. Decisions to confirm (+11 more)

### Community 12 - "docxFixups.ts"
Cohesion: 0.07
Nodes (35): child(), cssPt(), fixPageAnchors(), fixVmlShapes(), geometry(), hasAncestor(), PageGeometry, pageOffset() (+27 more)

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

### Community 17 - "TenderWorkspacePage.tsx"
Cohesion: 0.23
Nodes (14): DialogProps, Skeleton(), Tabs, TabsContent, TabsList(), TabsTrigger(), Tone, tones (+6 more)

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
Cohesion: 0.09
Nodes (22): devDependencies, eslint@^10.15.0, jsdom@^31.0.1, tailwindcss@^4.3.5, @testing-library/dom@^10.4.2, @testing-library/jest-dom@^8.0.0, @testing-library/react@^16.3.3, @types/node@^26.6.11 (+14 more)

### Community 29 - "useAuth"
Cohesion: 0.07
Nodes (56): react-router-dom, vitest, AppLayout(), initials(), NAV, AuthContext, AuthProvider(), AuthState (+48 more)

### Community 30 - "TenderFlow"
Cohesion: 0.18
Nodes (11): Deploy, Edge Functions, `.env`: React app, Environment files, Folder structure, Run locally, Scripts, Security rules (+3 more)

### Community 31 - "TenderListPage.tsx"
Cohesion: 0.24
Nodes (12): PAGE_SIZE_OPTIONS, DeadlineCell(), FILTER_KEYS, parsePage(), parsePageSize(), TenderListPage(), ThirdPartyCell(), downloadText() (+4 more)

### Community 33 - "TenderFormPage.tsx"
Cohesion: 0.17
Nodes (15): FormDateTimePicker(), MultiSelect, DATETIME_FIELDS, FormValues, optionalNumber, schema, short, TenderForm() (+7 more)

### Community 34 - "eslint.config.js"
Cohesion: 0.18
Nodes (10): @eslint/js@^10.0.1, eslint-plugin-react-hooks@^7.1.1, eslint-plugin-react-refresh@^0.5.8, globals@^17.14.0, typescript-eslint@^8.74.0, @eslint/js, eslint-plugin-react-hooks, eslint-plugin-react-refresh (+2 more)

### Community 35 - "tender.ts"
Cohesion: 0.20
Nodes (10): ProgressInput, CATEGORY_LABELS, DocumentVersion, OVERALL_STATUSES, PHASES, PRIORITIES, StageInstance, StageKey (+2 more)

### Community 36 - "ChecklistItemDialog.tsx"
Cohesion: 0.15
Nodes (16): @hookform/resolvers, react-hook-form, sonner, zod, docCategoryOptions(), Flag, itemSchema, ItemValues (+8 more)

### Community 37 - "status.ts"
Cohesion: 0.28
Nodes (7): DANGER, INFO, STATUS_HELP, STATUS_LABEL, statusTone(), SUCCESS, WARNING

### Community 38 - "ChecklistTab.tsx"
Cohesion: 0.07
Nodes (79): 12. Checks, useAuth(), RowSelection, SelectAllCheckbox(), SelectionBar(), useRowSelection(), getPageNumbers(), Pagination() (+71 more)

### Community 39 - "date-picker.tsx"
Cohesion: 0.15
Nodes (17): date-fns@^4.4.0, @radix-ui/react-popover@^1.3.1, react-day-picker@^10.0.2, date-fns, @radix-ui/react-popover, react-day-picker, BaseProps, calendarClasses (+9 more)

### Community 43 - "ItemsCard.tsx"
Cohesion: 0.14
Nodes (20): QueryLike, ReasonDialogProps, DECIMAL_FIELDS, ItemDialog(), itemSchema, ItemValues, pct, Preview() (+12 more)

### Community 44 - "EstimationTab.tsx"
Cohesion: 0.11
Nodes (60): EmptyState(), PageHeader(), QueryView(), DataTable(), DataTableProps, Card(), CardBody(), CardHeader() (+52 more)

## Knowledge Gaps
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `rpc()` connect `ChecklistTab.tsx` to `FeasibilityTab.tsx`, `ChecklistTab.tsx`, `EstimationTab.tsx`, `useAction`, `TenderFormPage.tsx`, `ChecklistItemDialog.tsx`, `EstimationTab.tsx`, `TenderFlow — Architecture (Phase 0)`, `useAuth`, `TenderFlow`?**
  _High betweenness centrality (0.086) - this node is a cross-community bridge._
- **Should `FeasibilityTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.09682539682539683 - nodes in this community are weakly interconnected._
- **Why does `TenderFlow — Architecture (Phase 0)` connect `TenderFlow — Architecture (Phase 0)` to `TenderFlow: end-to-end flow`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._
- **Should `ChecklistTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05638536221060493 - nodes in this community are weakly interconnected._
- **Why does `4. Key decisions` connect `TenderFlow — Architecture (Phase 0)` to `ChecklistTab.tsx`?**
  _High betweenness centrality (0.051) - this node is a cross-community bridge._
- **Should `EstimationTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07494824016563147 - nodes in this community are weakly interconnected._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.06025369978858351 - nodes in this community are weakly interconnected._