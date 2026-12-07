# TenderFlow: end-to-end flow

Five stages, one status each. Any active tender can be stopped with a reason.

```mermaid
flowchart LR
    A[1 Intake<br/>DRAFT] -->|Complete intake| B[2 Feasibility<br/>FEASIBILITY_REVIEW]
    A -->|Feasible: yes| C
    B -->|Feasible: yes| C[3 Estimation & quotation<br/>ESTIMATION_IN_PROGRESS]
    B -->|Feasible: yes, quotation already final| D
    A -->|Feasible: no| X([STOPPED])
    B -->|Feasible: no| X
    C -->|Mark quotation final| D[4 Documents & checklist<br/>DOCUMENT_PREPARATION]
    D -->|Mark as submitted| F([5 SUBMITTED])
```

| Phase | Stage | Status | Leaves when |
|---|---|---|---|
| Start | Intake | `DRAFT` | **Complete intake**, or a feasibility decision. Nothing is required |
| Start | Feasibility | `FEASIBILITY_REVIEW` | Feasible yes → Estimation (or Documents if the quotation is already final); no → Stopped |
| Middle | Estimation & quotation | `ESTIMATION_IN_PROGRESS` | A version is marked final (at least one estimate line) |
| Middle | Documents & checklist | `DOCUMENT_PREPARATION` | **Mark as submitted**: checklist not empty, every mandatory item accepted or N/A, final quotation |
| Final | Submitted | `SUBMITTED` | End. Read-only record of the submitted document versions |
| — | Stopped | `STOPPED` | End. Reason kept on the tender |

The quotation can be built and marked final from Intake onwards; it does not wait for feasibility.

## Access

| User | Sees | Can do |
|---|---|---|
| Admin | Every tender | Everything: create, run each stage, invite users, settings, audit log |
| Member | Only tenders they are added to (directly or through a team) | View the tender summary, tender documents, checklist and documents; preview and download files |

## Step by step

1. **Tenders → New tender.** Fill in what you know; no field is required (blank title → "Untitled tender"). Add the documents received with the tender under **Tender documents** (several files at once). They show at the top of the tender page; click one to preview it.
2. **Feasibility.** Record the tender's criteria (title, description, feasible or not for us). Then answer **Is this tender feasible for us?** Yes or No. No stops the tender.
3. **Estimation & quotation.** **Start estimate**, add estimate lines (title, role, total hours, developers, hourly rate, overhead, tax; all optional), then **Mark as final**. Click any value in the table to edit it in place. To change it later, start a new version and mark it final.
4. **Documents & checklist.** **Add item** for each document the tender needs. **Upload** the file; each new upload adds a version. Open the version list on an item to preview or download any version. **Review → Accept**, or mark **N/A** with a reason. When the progress bar is full, **Mark as submitted**.
5. **Submitted.** When, by whom, the quotation, and the exact accepted version of each checklist document.

## Estimate lines

| Value | Formula |
|---|---|
| Effort (person-hours) | Total hours (entered) |
| Hours per developer | Total hours ÷ developers (display) |
| Direct cost | Total hours × hourly rate |
| Line cost | Direct + overhead % (+ contingency % on older lines) |
| Duration (days) | Total hours ÷ developers ÷ 8 |
| Quotation | Total cost of the lines; tax per line. No markup or cost heads |

Blank total hours and rate save as 0, blank developers as 1.

## What the system blocks

| Attempt | Result |
|---|---|
| Not feasible, stop, N/A without a reason where asked | Blocked |
| A second feasibility decision | Blocked |
| Change a final quotation | Blocked; create a new version |
| Change the checklist outside Documents & checklist | Blocked |
| Accept an expired document | Blocked |
| Mark as submitted with an empty checklist, open mandatory items or no final quotation | Blocked |
| Remove a tender document a checklist item uses | Blocked |
| Upload, remove files or change criteria after Submitted or Stopped | Blocked |
| A member changes anything | Blocked by the database |

## Database files

| Path | Purpose |
|---|---|
| `supabase/migrations/` | Source of truth. Each change is a new migration, applied with `npx supabase db push` |
| `supabase/schema.sql` | All migrations joined in order: one file to build a fresh database. Not for a database that already has the migrations |
| `supabase/tests/` | Database tests (`npm run test:db`) |
