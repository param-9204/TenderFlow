# Graph Report - Require Manage  (2026-12-11)

## Corpus Check
- 154 files · ~180,036 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: .example 2, .mmd 2, (none) 1)

## Summary
- 1022 nodes · 3893 edges · 45 communities (40 shown, 5 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 18 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `784f7433`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- FeasibilityTab.tsx
- EstimationTab.tsx
- auth.tsx
- OverviewTab.tsx
- package.json
- _shared/supabase.ts
- TenderFlow — Setup Guide
- TenderListPage.tsx
- TenderWorkspacePage.tsx
- ItemsCard.tsx
- compilerOptions
- TenderFlow_Build_Spec.md
- docxFixups.ts
- deno-shim.d.ts
- compilerOptions
- 15. Phases
- 4. Tender workflow
- ChecklistItemDialog.tsx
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
- cn
- TenderFlow
- Button
- vercel.json
- TenderFormPage.tsx
- package.json
- tenders/api.ts
- ChecklistTab.tsx
- form-controls.tsx
- PenaltyTermDialog.tsx
- date-picker.tsx
- router.tsx
- useAuth
- vitest
- @testing-library/jest-dom
- 16. Testing

## God Nodes (most connected - your core abstractions)
1. `Button` - 87 edges
2. `cn()` - 74 edges
3. `useAuth()` - 52 edges
4. `unwrap()` - 52 edges
5. `react` - 50 edges
6. `Card()` - 49 edges
7. `useProfiles()` - 46 edges
8. `fmtDateTime()` - 43 edges
9. `useAction()` - 43 edges
10. `rpc()` - 42 edges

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

## Communities (45 total, 5 thin omitted)

### Community 0 - "FeasibilityTab.tsx"
Cohesion: 0.11
Nodes (32): useConfirm(), GridTd(), GridTh(), saveTerms(), CriterionKind, CriterionStatus, deleteCriterion(), FeasibilityAssessment (+24 more)

### Community 1 - "EstimationTab.tsx"
Cohesion: 0.10
Nodes (62): EmptyState(), PageHeader(), QueryLike, QueryView(), ReasonDialogProps, DataTable(), DataTableProps, getPageNumbers() (+54 more)

### Community 2 - "auth.tsx"
Cohesion: 0.20
Nodes (17): AuthContext, AuthProvider(), AuthState, DEACTIVATED_ACCOUNT_MESSAGE, RequireAuth(), baseProfile, mocks, renderApp() (+9 more)

### Community 3 - "OverviewTab.tsx"
Cohesion: 0.16
Nodes (28): ReasonDialog(), Checkbox, Select, ChecklistItem, ChecklistReviewDialog(), NotApplicableDialog(), ReopenDialog(), ReviewDecision (+20 more)

### Community 4 - "package.json"
Cohesion: 0.07
Nodes (29): dependencies, clsx@^2.1.1, decimal.js@^10.6.0, docx-preview@^0.4.1, jszip@^3.10.2, lucide-react@^1.81.0, @radix-ui/react-checkbox@^1.4.1, @radix-ui/react-dialog@^1.3.1 (+21 more)

### Community 5 - "_shared/supabase.ts"
Cohesion: 0.07
Nodes (59): Invite, INVITE_ROLES, InviteRole, parse(), redirectTo(), appOrigins, corsHeaders(), DbError (+51 more)

### Community 6 - "TenderFlow — Setup Guide"
Cohesion: 0.09
Nodes (22): 10.1 Daily reminders, 10.2 Storage cleanup (orphaned uploads), 10. Scheduled jobs, 11. Production deployment (frontend), 12. Checks, 13. Local Supabase (optional, needs Docker), 14. Troubleshooting, 15. Security checklist before go-live (+14 more)

### Community 7 - "TenderListPage.tsx"
Cohesion: 0.22
Nodes (13): PAGE_SIZE_OPTIONS, DeadlineCell(), FILTER_KEYS, parsePage(), parsePageSize(), TenderListPage(), ThirdPartyCell(), downloadText() (+5 more)

### Community 8 - "TenderWorkspacePage.tsx"
Cohesion: 0.18
Nodes (16): Tabs, TabsContent, TabsList(), TabsTrigger(), AllDocumentsTab(), useTender(), Fact(), TABS (+8 more)

### Community 9 - "ItemsCard.tsx"
Cohesion: 0.06
Nodes (71): decimal.js, CostHead, deleteEstimateItem(), EstimateItem, EstimateVersion, LINE_CATEGORIES, LINE_CATEGORY_LABELS, LineCategory (+63 more)

### Community 10 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleResolution, noEmit (+10 more)

### Community 11 - "TenderFlow_Build_Spec.md"
Cohesion: 0.12
Nodes (16): 10. Security, 11. Notifications, 12. Audit, 13. UX, 14. Business rules and edge cases, 17. Out of scope (v1), 18. Decisions to confirm, 19. References (+8 more)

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

### Community 17 - "ChecklistItemDialog.tsx"
Cohesion: 0.18
Nodes (14): FormDatePicker(), FormSelect(), MultiSelect, Textarea, deleteChecklistItem(), docCategoryOptions(), saveChecklistItem(), ChecklistItemDialog() (+6 more)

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
Nodes (25): devDependencies, eslint@^10.15.0, @eslint/js@^10.0.1, eslint-plugin-react-hooks@^7.1.1, eslint-plugin-react-refresh@^0.5.8, globals@^17.14.0, tailwindcss@^4.3.5, @testing-library/dom@^10.4.2 (+17 more)

### Community 29 - "cn"
Cohesion: 0.06
Nodes (64): react-dom@^19.3.1, react-router-dom@^7.18.7, lucide-react, react, react-dom, react-router-dom, AppLayout(), initials() (+56 more)

### Community 30 - "TenderFlow"
Cohesion: 0.18
Nodes (11): Deploy, Edge Functions, `.env`: React app, Environment files, Folder structure, Run locally, Scripts, Security rules (+3 more)

### Community 31 - "Button"
Cohesion: 0.07
Nodes (103): jszip, ErrorState(), LoadingState(), submit(), Button, Badge(), Dialog(), docCategoryLabel() (+95 more)

### Community 33 - "TenderFormPage.tsx"
Cohesion: 0.15
Nodes (15): DATETIME_FIELDS, FormValues, optionalNumber, schema, short, isTimeZone(), CATEGORIES, CATEGORY_LABELS (+7 more)

### Community 34 - "package.json"
Cohesion: 0.11
Nodes (18): class-variance-authority@^0.7.1, date-fns@^4.4.0, @date-fns/tz@^1.5.0, @radix-ui/react-dropdown-menu@^2.2.1, @radix-ui/react-slot@^1.5.0, jsdom@^31.0.1, @testing-library/react@^16.3.3, name (+10 more)

### Community 35 - "tenders/api.ts"
Cohesion: 0.23
Nodes (11): applyFilters(), applySort(), DEFAULT_SORT, fetchTendersForExport(), Filterable, SearchHit, SORT_COLUMN, SORTABLE (+3 more)

### Community 36 - "ChecklistTab.tsx"
Cohesion: 0.18
Nodes (17): sonner, @tanstack/react-query, checklistKeys, DOC_CATEGORIES, useChecklist(), REVIEWABLE, LOCKED, Request (+9 more)

### Community 37 - "form-controls.tsx"
Cohesion: 0.16
Nodes (20): react-hook-form@^7.92.0, react-hook-form, Field(), FieldProps, Label(), MultiSelectProps, PasswordInput, SelectOption (+12 more)

### Community 38 - "PenaltyTermDialog.tsx"
Cohesion: 0.14
Nodes (18): CHECKLIST_DONE, deletePenaltyTerm(), DOC_CATEGORY_LABELS, PENALTY_KIND_LABELS, PENALTY_TERM_KINDS, PENALTY_TERM_SEVERITIES, PENALTY_TERM_STATUSES, penaltyKindLabel() (+10 more)

### Community 39 - "date-picker.tsx"
Cohesion: 0.24
Nodes (12): BaseProps, calendarClasses, DatePicker, DateTimePicker, Footer(), FormDateTimePicker(), FormPickerProps, HOURS (+4 more)

### Community 40 - "router.tsx"
Cohesion: 0.18
Nodes (11): RequirePermission(), AuditPage, DashboardPage, FileViewerPage, guard(), SettingsPage, TenderFormPage, TenderListPage (+3 more)

### Community 41 - "useAuth"
Cohesion: 0.25
Nodes (10): @hookform/resolvers@^7.0.9, zod@^4.6.7, @hookform/resolvers, zod, useAuth(), CardBody(), OrganizationForm(), SettingsPage() (+2 more)

### Community 42 - "vitest"
Cohesion: 0.43
Nodes (5): vitest@^5.1.2, vitest, sanitizeSearchTerm(), SEARCH_COLUMNS, tenderSearchFilter()

### Community 44 - "16. Testing"
Cohesion: 0.67
Nodes (3): 16. Testing, Happy path, Negative cases

## Knowledge Gaps
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `rpc()` connect `OverviewTab.tsx` to `FeasibilityTab.tsx`, `EstimationTab.tsx`, `auth.tsx`, `TenderFormPage.tsx`, `ChecklistTab.tsx`, `form-controls.tsx`, `ItemsCard.tsx`, `TenderFlow — Architecture (Phase 0)`, `cn`, `TenderFlow`, `Button`?**
  _High betweenness centrality (0.090) - this node is a cross-community bridge._
- **Should `FeasibilityTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.10510510510510511 - nodes in this community are weakly interconnected._
- **Why does `react` connect `cn` to `FeasibilityTab.tsx`, `EstimationTab.tsx`, `package.json`, `auth.tsx`, `package.json`, `form-controls.tsx`, `OverviewTab.tsx`, `date-picker.tsx`, `router.tsx`, `ChecklistTab.tsx`, `ItemsCard.tsx`, `tenders/api.ts`, `TenderFormPage.tsx`, `TenderListPage.tsx`, `TenderWorkspacePage.tsx`, `Button`?**
  _High betweenness centrality (0.057) - this node is a cross-community bridge._
- **Should `EstimationTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.09501025290498975 - nodes in this community are weakly interconnected._
- **Why does `TenderFlow — Setup Guide` connect `TenderFlow — Setup Guide` to `TenderFlow: end-to-end flow`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.06896551724137931 - nodes in this community are weakly interconnected._
- **Should `_shared/supabase.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07394366197183098 - nodes in this community are weakly interconnected._