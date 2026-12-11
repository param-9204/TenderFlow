# Graph Report - Require Manage  (2026-12-11)

## Corpus Check
- 159 files · ~182,912 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: .example 2, .mmd 2, (none) 1)

## Summary
- 1038 nodes · 3962 edges · 41 communities (36 shown, 5 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 18 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `27b2848a`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- FeasibilityTab.tsx
- ChecklistTab.tsx
- money.ts
- common.tsx
- package.json
- _shared/supabase.ts
- TenderFlow — Setup Guide
- 3. Roles and permissions
- OverviewTab.tsx
- cn
- compilerOptions
- TenderFlow_Build_Spec.md
- docxFixups.ts
- deno-shim.d.ts
- compilerOptions
- 15. Phases
- 4. Tender workflow
- estimation/api.ts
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
- docxFixups.test.ts
- vercel.json
- TenderFormPage.tsx
- FileViewerPage.tsx
- Input
- PenaltyTermDialog.tsx
- date-picker.tsx
- ItemsCard.tsx
- EstimationTab.tsx
- ZipLike

## God Nodes (most connected - your core abstractions)
1. `Button` - 89 edges
2. `cn()` - 76 edges
3. `useAuth()` - 52 edges
4. `react` - 51 edges
5. `Card()` - 49 edges
6. `useProfiles()` - 46 edges
7. `unwrap()` - 44 edges
8. `rpc()` - 44 edges
9. `useAction()` - 44 edges
10. `DocumentsStageTab()` - 43 edges

## Surprising Connections (you probably didn't know these)
- `12. Checks` --references--> `confirm()`  [INFERRED]
  docs/setup.md → src/features/documents/DeleteVersions.tsx
- `4. Key decisions` --references--> `rpc()`  [INFERRED]
  docs/architecture.md → src/lib/supabase.ts
- `Stack` --references--> `rpc()`  [INFERRED]
  README.md → src/lib/supabase.ts
- `3.1 Permission format` --references--> `read()`  [INFERRED]
  TenderFlow_Build_Spec.md → src/features/documents/docxFixups.test.ts
- `7.1 S3 / MinIO` --references--> `getDownloadUrls()`  [INFERRED]
  TenderFlow_Build_Spec.md → src/lib/fileService.ts

## Import Cycles
- None detected.

## Communities (41 total, 5 thin omitted)

### Community 0 - "FeasibilityTab.tsx"
Cohesion: 0.10
Nodes (30): RowSelection, SelectAllCheckbox(), SelectionBar(), useRowSelection(), Checkbox, CriterionKind, CriterionStatus, deleteCriteria() (+22 more)

### Community 1 - "ChecklistTab.tsx"
Cohesion: 0.07
Nodes (103): sonner, @tanstack/react-query, ErrorState(), LoadingState(), useClientPagination(), Button, useConfirm(), Badge() (+95 more)

### Community 2 - "money.ts"
Cohesion: 0.23
Nodes (19): decimal.js, lineTotals(), D(), marginPct(), markupPct(), Num, priceFromMargin(), priceFromMarkup() (+11 more)

### Community 3 - "common.tsx"
Cohesion: 0.18
Nodes (18): QueryLike, ReasonDialog(), submit(), ReasonDialogProps, Field(), Select, Textarea, Skeleton() (+10 more)

### Community 4 - "package.json"
Cohesion: 0.05
Nodes (37): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, @date-fns/tz@^1.5.0, decimal.js@^10.6.0, docx-preview@^0.4.1, jszip@^3.10.2, lucide-react@^1.81.0 (+29 more)

### Community 5 - "_shared/supabase.ts"
Cohesion: 0.07
Nodes (59): Invite, INVITE_ROLES, InviteRole, parse(), redirectTo(), appOrigins, corsHeaders(), DbError (+51 more)

### Community 6 - "TenderFlow — Setup Guide"
Cohesion: 0.09
Nodes (22): 10.1 Daily reminders, 10.2 Storage cleanup (orphaned uploads), 10. Scheduled jobs, 11. Production deployment (frontend), 12. Checks, 13. Local Supabase (optional, needs Docker), 14. Troubleshooting, 15. Security checklist before go-live (+14 more)

### Community 7 - "3. Roles and permissions"
Cohesion: 0.14
Nodes (14): 3.2 Modules, 3.3 Default roles, 3.4 System role rules, 3.5 Custom roles, 3.6 Hard rules (enforced regardless of role config), 3.7 Screens, 3.8 Super Admin bootstrap, 3.9 Database objects (+6 more)

### Community 8 - "OverviewTab.tsx"
Cohesion: 0.05
Nodes (78): PAGE_SIZE_OPTIONS, phaseOf(), PILL_CLASS, ProgressBar(), ProgressInput, SEG_CLASS, segmentStates(), SegState (+70 more)

### Community 9 - "cn"
Cohesion: 0.07
Nodes (50): lucide-react, react, react-router-dom, AppLayout(), initials(), NAV, isChunkLoadError(), RouteError() (+42 more)

### Community 10 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleResolution, noEmit (+10 more)

### Community 11 - "TenderFlow_Build_Spec.md"
Cohesion: 0.10
Nodes (19): 10. Security, 11. Notifications, 12. Audit, 13. UX, 14. Business rules and edge cases, 16. Testing, 17. Out of scope (v1), 18. Decisions to confirm (+11 more)

### Community 12 - "docxFixups.ts"
Cohesion: 0.23
Nodes (15): child(), cssPt(), fixPageAnchors(), fixVmlShapes(), geometry(), hasAncestor(), PageGeometry, pageOffset() (+7 more)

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

### Community 17 - "estimation/api.ts"
Cohesion: 0.12
Nodes (18): CostHead, deleteEstimateItem(), estimateKeys, EstimateVersion, LineCategory, QuotationTerms, recalculate(), Role (+10 more)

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

### Community 29 - "useAuth"
Cohesion: 0.09
Nodes (41): AuthContext, AuthProvider(), AuthState, DEACTIVATED_ACCOUNT_MESSAGE, RequireAuth(), RequirePermission(), baseProfile, mocks (+33 more)

### Community 30 - "TenderFlow"
Cohesion: 0.18
Nodes (11): Deploy, Edge Functions, `.env`: React app, Environment files, Folder structure, Run locally, Scripts, Security rules (+3 more)

### Community 31 - "docxFixups.test.ts"
Cohesion: 0.22
Nodes (5): prepareDocx(), removeHiddenStrokes(), NS, read(), 3.1 Permission format

### Community 33 - "TenderFormPage.tsx"
Cohesion: 0.12
Nodes (21): react-hook-form@^7.92.0, react-hook-form, FieldProps, FormSelect(), Label(), MultiSelect, MultiSelectProps, SelectOption (+13 more)

### Community 35 - "FileViewerPage.tsx"
Cohesion: 0.16
Nodes (16): jszip, FileViewerPage, BlobViewer(), columnName(), DocxView(), Kind, KIND_BY_MIME, kindOf() (+8 more)

### Community 36 - "Input"
Cohesion: 0.36
Nodes (8): @hookform/resolvers@^7.0.9, @hookform/resolvers, Input, AccessOption(), inviteSchema, InviteUserDialog(), TenderPicker(), invokeFunction()

### Community 38 - "PenaltyTermDialog.tsx"
Cohesion: 0.10
Nodes (28): zod, FormDatePicker(), CHECKLIST_DONE, ChecklistItem, deleteChecklistItem(), deletePenaltyTerm(), DOC_CATEGORY_LABELS, docCategoryOptions() (+20 more)

### Community 39 - "date-picker.tsx"
Cohesion: 0.15
Nodes (18): date-fns@^4.4.0, @radix-ui/react-popover@^1.3.1, react-day-picker@^10.0.2, date-fns, @radix-ui/react-popover, react-day-picker, BaseProps, calendarClasses (+10 more)

### Community 43 - "ItemsCard.tsx"
Cohesion: 0.15
Nodes (20): EstimateItem, LINE_CATEGORIES, LINE_CATEGORY_LABELS, MAX_CONTRACT_YEARS, DECIMAL_FIELDS, ItemDialog(), itemSchema, ItemValues (+12 more)

### Community 44 - "EstimationTab.tsx"
Cohesion: 0.08
Nodes (84): useAuth(), EmptyState(), PageHeader(), QueryView(), DataTable(), DataTableProps, Pagination(), StatusBadge() (+76 more)

## Knowledge Gaps
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `rpc()` connect `common.tsx` to `FeasibilityTab.tsx`, `ChecklistTab.tsx`, `TenderFormPage.tsx`, `PenaltyTermDialog.tsx`, `OverviewTab.tsx`, `cn`, `EstimationTab.tsx`, `estimation/api.ts`, `TenderFlow — Architecture (Phase 0)`, `useAuth`, `TenderFlow`?**
  _High betweenness centrality (0.090) - this node is a cross-community bridge._
- **Should `FeasibilityTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.10158730158730159 - nodes in this community are weakly interconnected._
- **Why does `react` connect `cn` to `FeasibilityTab.tsx`, `TenderFormPage.tsx`, `ChecklistTab.tsx`, `common.tsx`, `package.json`, `FileViewerPage.tsx`, `Input`, `date-picker.tsx`, `OverviewTab.tsx`, `ItemsCard.tsx`, `EstimationTab.tsx`, `devDependencies`, `useAuth`?**
  _High betweenness centrality (0.055) - this node is a cross-community bridge._
- **Should `ChecklistTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07490465293668955 - nodes in this community are weakly interconnected._
- **Why does `TenderFlow — Architecture (Phase 0)` connect `TenderFlow — Architecture (Phase 0)` to `TenderFlow: end-to-end flow`?**
  _High betweenness centrality (0.044) - this node is a cross-community bridge._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.05405405405405406 - nodes in this community are weakly interconnected._
- **Should `_shared/supabase.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07394366197183098 - nodes in this community are weakly interconnected._