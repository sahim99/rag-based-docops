# RAG-based DocOps

**Turn documents into action.**

[![Live demo](https://img.shields.io/badge/Live%20Demo-DocOps-197a69?style=for-the-badge)](https://rag-based-docops.vercel.app/) [![Next.js](https://img.shields.io/badge/Next.js-15-111827?style=flat)](https://nextjs.org/) [![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-336791?style=flat)](https://github.com/pgvector/pgvector) [![Groq](https://img.shields.io/badge/LLM-Groq-f55036?style=flat)](https://console.groq.com/docs)

**🚀 Live application:** [rag-based-docops.vercel.app](https://rag-based-docops.vercel.app/)

DocOps is a document-intelligence workspace built with Next.js, PostgreSQL + pgvector, browser-side semantic embeddings, and Groq-powered grounded AI. Upload a searchable PDF or TXT directly without creating an account, read the summary, ask questions with source references, and turn document findings into human-reviewable action checklists. A portfolio prototype, not a production financial or legal review system.

## Live product screens

The following are **actual synthetic-sample screenshots from the initial deployed release** (before guest-first navigation). No personal documents or credentials are shown.

### Document overview — summary and key points

![DocOps live overview showing synthetic invoice summary](docops-overview.jpeg)

### Grounded RAG chat — dark mode and clickable source evidence

![DocOps live grounded chat with exact source evidence highlighted](docops-chat-dark.jpeg)

### Document-to-action — vendor reconciliation

![DocOps live reconciliation showing INR 8,500 discrepancy and review checklist](docops-reconciliation.jpeg)

## Product workflows

- **Document overview:** PDF/TXT upload, page-aware chunking, immediate extractive summary, key points with source-page references, and optional AI summary.
- **Cited chat:** ask questions over a single indexed document. Cosine similarity and PostgreSQL full-text search combine to rank candidate excerpts. Cloud answers require validated verbatim citations; the app abstains when relevant evidence or exact quote support is missing.
- **Evidence workspace:** navigate document pages, view extracted source text and highlight the exact cited quote. The original PDF is rendered from the selected file in the current browser tab.
- **Agent workflow:** select 2–5 related vendor documents, extract labeled invoice/PO fields and totals, compare same-currency amounts using integer minor units, flag missing/mismatched amounts, review proposed actions, and export CSV.
- **Guest-first workspace:** no sign-in required to upload, review, chat, reconcile or export. A 24-hour opaque browser session is isolated through owner-scoped queries and PostgreSQL RLS. Clear the guest workspace to remove its text, chunks and messages. Expired guest data is cleaned opportunistically during later guest creation. Legacy username/password accounts are not surfaced in the new flow.
- **Performance:** small quantized embedding model, batched worker execution, document hash deduplication, bounded context, fixed usage caps. Session dashboard reports observed model/retrieval latency and API token counts, not invented benchmark metrics.
- **Theme & mobile:** refined off-white and deep-teal dark mode, accessible controls, restrained motion and responsive chat composer.

## Initial deployment tests (before guest-first upgrade)

| Check | Actual result |
|---|---|
| Local production build | Passed (Next.js 15) |
| Automated deterministic unit tests | 9/9 passed |
| Local production HTTP smoke tests | 7/7 passed — app/health, anonymous session, protected routes, malformed signup, cross-origin rejection |
| Live Vercel production build | Ready, built from the verified source tree |
| Authentication & database | New synthetic account created; private workspace loaded; synthetic documents indexed using scoped Neon storage |
| Browser embeddings | Real MiniLM worker generated embeddings for both built-in sample TXT documents |
| Groq model summaries | Live cited summaries generated for the synthetic documents |
| Grounded factual chat | Invoice total returned as INR 48,500, linked to page 1; click highlighted verbatim source evidence |
| Citation safeguard | A compound question abstained when no exact supporting model citation could be verified; this is expected fallback, not proof of perfect answer accuracy |
| Reconciliation | Actual invoice vs purchase order difference: INR 8,500.00 |
| Review/export | Checklist marked 1/1 reviewed, CSV file downloaded |

Try it yourself: open the live site directly, choose a PDF/TXT or click **Try sample**, and enable AI only if you consent to sending selected excerpts to Groq. Ask “What is the invoice total?” inside the Invoice-2041.txt workspace and open its citation. In **Agent workflows**, select both documents and run reconciliation.

## Guest-first and explicitly saved workspaces

All uploads are staged as temporary guest documents, even when Google is connected. Save is a separate action: if Google OIDC is configured, sign in, then confirm Save for that one document. Only that document and its current conversation are copied to the linked Google owner; repeated Save returns the existing saved document, not another copy. Sign out removes access to saved documents while leaving the guest workspace separate. Connecting Google never imports guest or legacy-account data automatically. Guest access expires after 24 hours; clearing the guest workspace deletes current guest data, and old guest documents are pruned in bounded batches on later guest creation. Anonymous owner metadata may remain. Avoid confidential documents in this public portfolio demo.

**Google configuration:** Google identity integration uses the official Google OAuth library, PKCE, state and nonce, verifies the ID token and maps only the immutable Google subject identifier. Configure an authorized Web application OAuth client, with the exact redirect URI below, in your own Google Cloud project. Until real credentials are configured, sign-in is visibly unavailable and Save cannot report success. All other guest features continue. Google cross-device persistence requires a real configured OAuth client and live verification.

## Architecture


```mermaid
flowchart LR
  A[Next.js workspace] --> B[PDF.js or text parser]
  B --> C[Page-aware chunks]
  C --> D[MiniLM semantic embedding worker]
  D --> E[Authenticated API]
  E --> F[(Neon Postgres + pgvector)]
  G[Question + embedding] --> E
  E --> H[Vector + full-text retrieval]
  H --> I[Extractive evidence]
  H --> J[Groq - user opt-in]
  J --> L[Exact quote verification]
  I --> K[Cited answer and source panel]
  L --> K
  F --> M[Field extraction and deterministic comparison]
  M --> N[Human review checklist and CSV]
```

The browser extracts document text and computes embeddings with **Xenova/all-MiniLM-L6-v2** (384 dimensions). The backend stores parsed text chunks, embeddings and workspace metadata, not the original PDF binary. When AI mode is enabled, selected excerpts and questions reach Groq; the whole original file is not sent. Extractive mode remains available. Consult the provider's policies before uploading sensitive documents.

| Layer | Technology |
|---|---|
| UI/server routes | Next.js 15, React 19, Lucide |
| PDF parsing | PDF.js worker |
| Embeddings | Transformers.js, MiniLM WASM worker |
| Database | Neon PostgreSQL, pgvector, generated tsvector, row-level security |
| Model | Groq OpenAI-compatible API, configurable supported inference model |
| Deployment | Vercel Hobby and Neon free plan |

## Quick start

Node.js 20+ recommended. The dependency configuration disables install scripts because browser-side inference does not require native CUDA binaries. The build command explicitly copies PDF.js's browser worker.

```bash
git clone https://github.com/sahim99/rag-based-docops.git
cd rag-based-docops
npm ci
cp .env.example .env.local
npm run dev
```

Provision a PostgreSQL database with pgvector and apply the versioned SQL migrations with an owner account. Create the restricted **docops_runtime** role before migration 002. Verify the runtime role is not superuser or a member of a role bypassing RLS; review migration 003 against provider memberships. Never apply these migrations to an unrelated database.

| Environment variable | Purpose |
|---|---|
| DATABASE_URL | Required runtime role pooled Neon connection, server-only |
| GROQ_API_KEY | Dedicated API key; optional, server-only |
| GROQ_MODEL | Supported model identifier; default openai/gpt-oss-20b |
| GOOGLE_CLIENT_ID | Optional Google web OAuth client ID (server-side) |
| GOOGLE_CLIENT_SECRET | Optional Google OAuth secret, server-only |
| GOOGLE_REDIRECT_URI | Exact authorized callback, e.g. https://rag-based-docops.vercel.app/api/google/callback |

Never commit .env.local, DB passwords, API keys, or actual private documents.

```bash
npm test
npm run build
npm start
```

## Retrieval details and cost controls

Normalized 384-dimensional query embedding, cosine similarity, and full-text ranking provide a hybrid ranker. At most six passages are passed to the answer formatter, capped at approximately 6,500 characters. The cosine threshold supports abstention but isn't calibrated on a labeled benchmark. Exact quote checks confirm cited text exists, not that every generated claim is necessarily correct. Long-document summaries sample distributed chunks and are not exhaustive.

Compact JSON is used for current small structured payloads. TOON could reduce repeated metadata in larger arrays, but is not enabled without a measured tokenizer comparison showing benefit. Global daily, per-visitor and per-owner caps bound provider usage. Free-tier quotas can change; no paid upgrades are required for the tested demo.

## HTTP API

Document operations use the browser guest session and/or verified Google account. Owner identity derives server-side from token-hash lookups, not client parameters. Direct document access without either valid owner returns not found.

| Method | Route | Function |
|---|---|---|
| GET | /api/session | Guest and Google session status |
| POST | /api/session/guest | Start/reuse isolated guest session |
| POST | /api/session/clear | Clear temporary guest documents |
| GET | /api/google/start, /api/google/callback | Optional configured Google OAuth |
| POST | /api/google/logout | Disconnect Google only |
| POST | /api/documents/:id/save | Explicitly save the chosen guest document to Google-linked account |
| GET/POST | /api/documents | List/insert indexed documents |
| DELETE | /api/documents/:id | Delete document and associations |
| GET | /api/documents/:id/messages | Retrieve conversation |
| GET | /api/documents/:id/evidence?page=1 | Inspect page text |
| POST | /api/documents/:id/chat | Retrieval-grounded answer |
| POST | /api/documents/:id/cloud-summary | Explicitly opt-in AI summary |
| POST | /api/workflow | Reconcile selected documents |
| GET | /api/health | Configuration readiness (not connectivity) |

## Limitations

- Searchable PDF and TXT only; scanned PDF OCR, DOCX and Excel ingestion are not implemented. Original PDF preview is available for the file selected in the current browser tab only. Original PDF binaries are not stored; reopened or saved documents show extracted page text. A live synthetic two-page PDF test verified upload, summary, page navigation, cited chat, original canvas preview and extracted-text persistence after reload.
- Browser model downloads on first use, so initial latency depends on network and hardware. Avoid treating first-load speed as benchmarked.
- Max 4 MB, 60 pages, 80 chunks and 15 temporary and 15 saved documents per workspace; quotas limit session issuance, ingestion, chat and reconciliation.
- Reconciliation is deterministic pattern extraction for labeled totals, not a universal financial parser; all decisions require human review.
- Guest access expires after 24 hours. Guest content is removed when cleared or through bounded opportunistic cleanup on subsequent guest creation, not guaranteed physical deletion exactly at the 24-hour mark. Saved content persists until deleted in the linked account. Legacy data remains unchanged and is inaccessible through the new guest/Google routes. User-uploaded content is not written to application logs.
- No external execution, approval automation or persisted audit checklist. Review decisions are edited and exported locally.

## Repository history and credits

Original FastAPI/FAISS/Streamlit implementation from the same repository is preserved under [legacy-python](legacy-python/README.md), with Git history intact.

Built with open-source [Next.js](https://nextjs.org/), [PDF.js](https://github.com/mozilla/pdf.js), [Transformers.js](https://github.com/huggingface/transformers.js), [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), [pgvector](https://github.com/pgvector/pgvector), and [Lucide](https://lucide.dev/). Hosted with [Vercel](https://vercel.com/) and [Neon](https://neon.com/); optional inference via [GroqCloud](https://console.groq.com/docs).

---

**DocOps** — Evidence first. Insights next. Actions always reviewed.
