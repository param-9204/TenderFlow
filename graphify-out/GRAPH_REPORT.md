# Graph Report - Require Manage  (2026-12-11)

## Corpus Check
- 156 files · ~181,479 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: .example 2, .mmd 2, (none) 1)

## Summary
- 1031 nodes · 3941 edges · 37 communities (32 shown, 5 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 18 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `93348b21`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- FeasibilityTab.tsx
- EstimationTab.tsx
- errorMessage
- ChecklistTab.tsx
- package.json
- _shared/supabase.ts
- TenderFlow — Setup Guide
- 3. Roles and permissions
- TenderWorkspacePage.tsx
- ItemsCard.tsx
- compilerOptions
- TenderFlow_Build_Spec.md
- docxFixups.ts
- deno-shim.d.ts
- compilerOptions
- 15. Phases
- 4. Tender workflow
- eslint.config.js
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
- Button
- vercel.json
- TenderFormPage.tsx
- PenaltyTermsTab.tsx
- PenaltyTermDialog.tsx
- @testing-library/jest-dom

## God Nodes (most connected - your core abstractions)
1. `Button` - 89 edges
2. `cn()` - 74 edges
3. `unwrap()` - 54 edges
4. `useAuth()` - 52 edges
5. `react` - 51 edges
6. `Card()` - 49 edges
7. `useProfiles()` - 46 edges
8. `useAction()` - 44 edges
9. `DocumentsStageTab()` - 43 edges
10. `fmtDateTime()` - 43 edges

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

## Communities (37 total, 5 thin omitted)

### Community 0 - "FeasibilityTab.tsx"
Cohesion: 0.06
Nodes (54): react-hook-form@^7.92.0, react-hook-form, Field(), FieldProps, Input, Label(), MultiSelectProps, SelectOption (+46 more)

### Community 1 - "EstimationTab.tsx"
Cohesion: 0.09
Nodes (74): SettingsPage, EmptyState(), PageHeader(), QueryView(), DataTable(), DataTableProps, getPageNumbers(), PAGE_SIZE_OPTIONS (+66 more)

### Community 2 - "errorMessage"
Cohesion: 0.15
Nodes (25): submit(), remove(), UploadButton(), onChange(), ALLOWED_MIME, downloadFile(), DownloadResult, fetchBlob() (+17 more)

### Community 3 - "ChecklistTab.tsx"
Cohesion: 0.16
Nodes (28): RowSelection, SelectAllCheckbox(), SelectionBar(), useRowSelection(), ReasonDialog(), Checkbox, Dialog(), ListButton (+20 more)

### Community 4 - "package.json"
Cohesion: 0.06
Nodes (46): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, date-fns@^4.4.0, @date-fns/tz@^1.5.0, docx-preview@^0.4.1, @hookform/resolvers@^7.0.9, lucide-react@^1.81.0 (+38 more)

### Community 5 - "_shared/supabase.ts"
Cohesion: 0.07
Nodes (59): Invite, INVITE_ROLES, InviteRole, parse(), redirectTo(), appOrigins, corsHeaders(), DbError (+51 more)

### Community 6 - "TenderFlow — Setup Guide"
Cohesion: 0.09
Nodes (22): 10.1 Daily reminders, 10.2 Storage cleanup (orphaned uploads), 10. Scheduled jobs, 11. Production deployment (frontend), 12. Checks, 13. Local Supabase (optional, needs Docker), 14. Troubleshooting, 15. Security checklist before go-live (+14 more)

### Community 7 - "3. Roles and permissions"
Cohesion: 0.12
Nodes (16): read(), 3.1 Permission format, 3.2 Modules, 3.3 Default roles, 3.4 System role rules, 3.5 Custom roles, 3.6 Hard rules (enforced regardless of role config), 3.7 Screens (+8 more)

### Community 8 - "TenderWorkspacePage.tsx"
Cohesion: 0.09
Nodes (41): lucide-react, TenderWorkspacePage, phaseOf(), PILL_CLASS, ProgressBar(), ProgressInput, SEG_CLASS, segmentStates() (+33 more)

### Community 9 - "ItemsCard.tsx"
Cohesion: 0.06
Nodes (77): decimal.js@^10.6.0, zod@^4.6.7, decimal.js, zod, GridTd(), GridTh(), CostHead, deleteEstimateItem() (+69 more)

### Community 10 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleResolution, noEmit (+10 more)

### Community 11 - "TenderFlow_Build_Spec.md"
Cohesion: 0.10
Nodes (19): 10. Security, 11. Notifications, 12. Audit, 13. UX, 14. Business rules and edge cases, 16. Testing, 17. Out of scope (v1), 18. Decisions to confirm (+11 more)

### Community 12 - "docxFixups.ts"
Cohesion: 0.08
Nodes (39): jszip@^3.10.2, jszip, FileViewerPage, LoadingState(), child(), cssPt(), fixPageAnchors(), fixVmlShapes() (+31 more)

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

### Community 17 - "eslint.config.js"
Cohesion: 0.18
Nodes (10): @eslint/js@^10.0.1, eslint-plugin-react-hooks@^7.1.1, eslint-plugin-react-refresh@^0.5.8, globals@^17.14.0, typescript-eslint@^8.74.0, @eslint/js, eslint-plugin-react-hooks, eslint-plugin-react-refresh (+2 more)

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
Cohesion: 0.10
Nodes (20): devDependencies, eslint@^10.15.0, jsdom@^31.0.1, tailwindcss@^4.3.5, @testing-library/dom@^10.4.2, @testing-library/react@^16.3.3, @types/node@^26.6.11, @types/react@^19.3.3 (+12 more)

### Community 29 - "useAuth"
Cohesion: 0.06
Nodes (66): react, react-router-dom, @tanstack/react-query, vitest, AppLayout(), initials(), NAV, AuthContext (+58 more)

### Community 30 - "TenderFlow"
Cohesion: 0.18
Nodes (11): Deploy, Edge Functions, `.env`: React app, Environment files, Folder structure, Run locally, Scripts, Security rules (+3 more)

### Community 31 - "Button"
Cohesion: 0.16
Nodes (32): sonner, ErrorState(), Button, useConfirm(), DocumentPreviewDialog(), fileSize(), FileViewer(), SubmittedDoc (+24 more)

### Community 33 - "TenderFormPage.tsx"
Cohesion: 0.05
Nodes (63): TenderFormPage, TenderListPage, BaseProps, calendarClasses, DatePicker, DateTimePicker, Footer(), FormDatePicker() (+55 more)

### Community 36 - "PenaltyTermsTab.tsx"
Cohesion: 0.17
Nodes (32): useClientPagination(), Select, Textarea, Badge(), docCategoryLabel(), usePenaltyTerms(), ChecklistRow(), DeleteVersionButton() (+24 more)

### Community 38 - "PenaltyTermDialog.tsx"
Cohesion: 0.09
Nodes (30): CHECKLIST_DONE, ChecklistItem, checklistKeys, deleteChecklistItem(), deleteChecklistItems(), deletePenaltyTerm(), DOC_CATEGORIES, DOC_CATEGORY_LABELS (+22 more)

## Knowledge Gaps
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `rpc()` connect `ChecklistTab.tsx` to `FeasibilityTab.tsx`, `EstimationTab.tsx`, `errorMessage`, `TenderFormPage.tsx`, `PenaltyTermsTab.tsx`, `ItemsCard.tsx`, `TenderFlow — Architecture (Phase 0)`, `useAuth`, `TenderFlow`, `Button`?**
  _High betweenness centrality (0.101) - this node is a cross-community bridge._
- **Should `FeasibilityTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06153846153846154 - nodes in this community are weakly interconnected._
- **Why does `TenderFlow — Architecture (Phase 0)` connect `TenderFlow — Architecture (Phase 0)` to `TenderFlow: end-to-end flow`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **Should `EstimationTab.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.08542319749216301 - nodes in this community are weakly interconnected._
- **Why does `react` connect `useAuth` to `FeasibilityTab.tsx`, `EstimationTab.tsx`, `TenderFormPage.tsx`, `ChecklistTab.tsx`, `package.json`, `PenaltyTermsTab.tsx`, `errorMessage`, `TenderWorkspacePage.tsx`, `ItemsCard.tsx`, `docxFixups.ts`, `Button`?**
  _High betweenness centrality (0.053) - this node is a cross-community bridge._
- **Should `errorMessage` be split into smaller, more focused modules?**
  _Cohesion score 0.1452991452991453 - nodes in this community are weakly interconnected._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.05920444033302498 - nodes in this community are weakly interconnected._