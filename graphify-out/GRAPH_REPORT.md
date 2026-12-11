# Graph Report - Require Manage  (2026-12-11)

## Corpus Check
- 163 files · ~184,450 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: .example 2, .mmd 2, (none) 1)

## Summary
- 1063 nodes · 4013 edges · 42 communities (37 shown, 5 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 18 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `bb1491c9`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- FeasibilityTab.tsx
- ChecklistTab.tsx
- EstimationTab.tsx
- form-controls.tsx
- package.json
- _shared/supabase.ts
- TenderFlow — Setup Guide
- useAction
- cn
- ChecklistItemDialog.tsx
- compilerOptions
- TenderFlow_Build_Spec.md
- docxFixups.ts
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
- auth.tsx
- TenderFlow
- PenaltyTermDialog.tsx
- vercel.json
- 3. Roles and permissions
- eslint.config.js
- date-picker.tsx
- rpc
- storageError.ts
- confirm.tsx
- package.json
- @testing-library/jest-dom
- OverviewTab.tsx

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

## Communities (42 total, 5 thin omitted)

### Community 0 - "FeasibilityTab.tsx"
Cohesion: 0.08
Nodes (47): GridTd(), GridTh(), Popover(), PopoverItem(), saveChecklistItem(), savePenaltyTerm(), CriterionKind, CriterionStatus (+39 more)

### Community 1 - "ChecklistTab.tsx"
Cohesion: 0.06
Nodes (116): lucide-react, react, sonner, @tanstack/react-query, isChunkLoadError(), RouteError(), RowSelection, SelectAllCheckbox() (+108 more)

### Community 2 - "EstimationTab.tsx"
Cohesion: 0.06
Nodes (70): decimal.js, CostHead, deleteEstimateItem(), EstimateItem, estimateKeys, EstimateVersion, LINE_CATEGORIES, LINE_CATEGORY_LABELS (+62 more)

### Community 3 - "form-controls.tsx"
Cohesion: 0.14
Nodes (16): Checkbox, FieldProps, Label(), MultiSelectProps, SelectOption, SelectProps, TeamWithMembers, useInvalidateAccess() (+8 more)

### Community 4 - "package.json"
Cohesion: 0.07
Nodes (29): dependencies, @date-fns/tz@^1.5.0, decimal.js@^10.6.0, docx-preview@^0.4.1, @hookform/resolvers@^7.0.9, lucide-react@^1.81.0, @radix-ui/react-checkbox@^1.4.1, @radix-ui/react-popover@^1.3.1 (+21 more)

### Community 5 - "_shared/supabase.ts"
Cohesion: 0.06
Nodes (68): RFC-6266, RFC-8187, Invite, INVITE_ROLES, InviteRole, parse(), redirectTo(), asciiFilename() (+60 more)

### Community 6 - "TenderFlow — Setup Guide"
Cohesion: 0.08
Nodes (24): 10.1 Daily reminders, 10.2 Storage cleanup (orphaned uploads), 10. Scheduled jobs, 11. Production deployment (frontend), 12. Checks, 13. Local Supabase (optional, needs Docker), 14. Troubleshooting, 15. Security checklist before go-live (+16 more)

### Community 7 - "useAction"
Cohesion: 0.24
Nodes (17): useConfirm(), Field(), Input, Textarea, Dialog(), deleteChecklistItem(), docCategoryOptions(), ChecklistItemDialog() (+9 more)

### Community 8 - "cn"
Cohesion: 0.07
Nodes (55): PAGE_SIZE_OPTIONS, phaseOf(), PILL_CLASS, ProgressBar(), ProgressInput, SEG_CLASS, segmentStates(), SegState (+47 more)

### Community 9 - "ChecklistItemDialog.tsx"
Cohesion: 0.16
Nodes (14): @hookform/resolvers, zod, ChecklistItem, Flag, itemSchema, ItemValues, settingsSchema, SettingsValues (+6 more)

### Community 10 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleResolution, noEmit (+10 more)

### Community 11 - "TenderFlow_Build_Spec.md"
Cohesion: 0.10
Nodes (19): 10. Security, 11. Notifications, 12. Audit, 13. UX, 14. Business rules and edge cases, 16. Testing, 17. Out of scope (v1), 18. Decisions to confirm (+11 more)

### Community 12 - "docxFixups.ts"
Cohesion: 0.08
Nodes (36): jszip@^3.10.2, jszip, child(), cssPt(), fixPageAnchors(), fixVmlShapes(), geometry(), hasAncestor() (+28 more)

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
Cohesion: 0.18
Nodes (15): FormSelect(), MultiSelect, useTender(), DATETIME_FIELDS, FormValues, optionalNumber, schema, short (+7 more)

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
Cohesion: 0.11
Nodes (19): devDependencies, eslint@^10.15.0, jsdom@^31.0.1, tailwindcss@^4.3.5, @testing-library/dom@^10.4.2, @testing-library/react@^16.3.3, @types/node@^26.6.11, @types/react@^19.3.3 (+11 more)

### Community 29 - "auth.tsx"
Cohesion: 0.07
Nodes (49): react-router-dom@^7.18.7, vitest@^5.1.2, react-router-dom, vitest, AppLayout(), initials(), NAV, AuthContext (+41 more)

### Community 30 - "TenderFlow"
Cohesion: 0.18
Nodes (11): Deploy, Edge Functions, `.env`: React app, Environment files, Folder structure, Run locally, Scripts, Security rules (+3 more)

### Community 31 - "PenaltyTermDialog.tsx"
Cohesion: 0.16
Nodes (15): CHECKLIST_DONE, deletePenaltyTerm(), DOC_CATEGORY_LABELS, PENALTY_KIND_LABELS, PENALTY_TERM_KINDS, PENALTY_TERM_SEVERITIES, PENALTY_TERM_STATUSES, penaltyKindLabel() (+7 more)

### Community 33 - "3. Roles and permissions"
Cohesion: 0.12
Nodes (16): read(), 3.1 Permission format, 3.2 Modules, 3.3 Default roles, 3.4 System role rules, 3.5 Custom roles, 3.6 Hard rules (enforced regardless of role config), 3.7 Screens (+8 more)

### Community 34 - "eslint.config.js"
Cohesion: 0.18
Nodes (10): @eslint/js@^10.0.1, eslint-plugin-react-hooks@^7.1.1, eslint-plugin-react-refresh@^0.5.8, globals@^17.14.0, typescript-eslint@^8.74.0, @eslint/js, eslint-plugin-react-hooks, eslint-plugin-react-refresh (+2 more)

### Community 35 - "date-picker.tsx"
Cohesion: 0.21
Nodes (14): react-hook-form, BaseProps, calendarClasses, DatePicker, DateTimePicker, Footer(), FormDatePicker(), FormDateTimePicker() (+6 more)

### Community 36 - "rpc"
Cohesion: 0.38
Nodes (9): ReasonDialog(), submit(), Select, ChecklistReviewDialog(), NotApplicableDialog(), ReopenDialog(), ReviewDecision, DeadlineDialog() (+1 more)

### Community 37 - "storageError.ts"
Cohesion: 0.38
Nodes (6): decodeXml(), parseStorageErrorXml(), StorageError, storageErrorFromResponse(), StorageErrorInfo, storageErrorMessage()

### Community 38 - "confirm.tsx"
Cohesion: 0.36
Nodes (7): ConfirmContext, ConfirmDialog(), ConfirmDialogProps, ConfirmFn, ConfirmOptions, ConfirmProvider(), UnsavedChangesGuard()

### Community 39 - "package.json"
Cohesion: 0.11
Nodes (18): class-variance-authority@^0.7.1, clsx@^2.1.1, date-fns@^4.4.0, @radix-ui/react-dialog@^1.3.1, @radix-ui/react-dropdown-menu@^2.2.1, react-day-picker@^10.0.2, @tanstack/react-table@^8.21.3, name (+10 more)

### Community 44 - "OverviewTab.tsx"
Cohesion: 0.08
Nodes (88): useAuth(), EmptyState(), PageHeader(), QueryView(), DataTable(), DataTableProps, getPageNumbers(), Pagination() (+80 more)

## Knowledge Gaps
- **2 isolated node(s):** `RFC-6266`, `RFC-8187`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 336 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `auth.tsx` to `EstimationTab.tsx`, `_shared/supabase.ts`, `storageError.ts`, `package.json`, `cn`?**
  _High betweenness centrality (0.124) - this node is a cross-community bridge._
- **What connects `RFC-6266`, `RFC-8187` to the rest of the system?**
  _2 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `FeasibilityTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07609427609427609 - nodes in this community are weakly interconnected._
- **Why does `rpc()` connect `rpc` to `FeasibilityTab.tsx`, `ChecklistTab.tsx`, `EstimationTab.tsx`, `TenderFlow — Setup Guide`, `useAction`, `ChecklistItemDialog.tsx`, `OverviewTab.tsx`, `TenderFormPage.tsx`, `TenderFlow — Architecture (Phase 0)`, `auth.tsx`, `TenderFlow`?**
  _High betweenness centrality (0.113) - this node is a cross-community bridge._
- **Should `ChecklistTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05973429227849366 - nodes in this community are weakly interconnected._
- **Why does `react` connect `ChecklistTab.tsx` to `FeasibilityTab.tsx`, `EstimationTab.tsx`, `date-picker.tsx`, `package.json`, `form-controls.tsx`, `confirm.tsx`, `package.json`, `cn`, `rpc`, `ChecklistItemDialog.tsx`, `OverviewTab.tsx`, `docxFixups.ts`, `TenderFormPage.tsx`, `auth.tsx`?**
  _High betweenness centrality (0.059) - this node is a cross-community bridge._
- **Should `EstimationTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06234567901234568 - nodes in this community are weakly interconnected._