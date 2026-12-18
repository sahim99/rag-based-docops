# RAG-based DocOps

**Turn documents into action.**

[![Live demo](https://img.shields.io/badge/Live%20Demo-DocOps-197a69?style=for-the-badge)](https://rag-based-docops.vercel.app/) [![Next.js](https://img.shields.io/badge/Next.js-15-111827?style=flat)](https://nextjs.org/) [![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-336791?style=flat)](https://github.com/pgvector/pgvector) [![Groq](https://img.shields.io/badge/LLM-Groq-f55036?style=flat)](https://console.groq.com/docs)

**🚀 Live application:** [rag-based-docops.vercel.app](https://rag-based-docops.vercel.app/)

DocOps is a document-intelligence workspace built with Next.js, PostgreSQL + pgvector, browser-side semantic embeddings, and Groq-powered grounded AI. Upload a searchable PDF or TXT, read the summary, ask questions with source references, and turn document findings into human-reviewable action checklists. A portfolio prototype, not a production financial or legal review system.

## Live product screens

The following are **actual screenshots of the deployed application** using its built-in synthetic invoice and purchase-order samples. No personal documents or credentials are shown.

### Document overview — summary and key points

![DocOps live overview showing synthetic invoice summary](docops-overview.jpeg)

### Grounded RAG chat — dark mode and clickable source evidence

![DocOps live grounded chat with exact source evidence highlighted](docops-chat-dark.jpeg)

### Document-to-action — vendor reconciliation

![DocOps live reconciliation showing INR 8,500 discrepancy and review checklist](docops-reconciliation.jpeg)

## Product workflows

- **Document overview:** PDF/TXT upload, page-aware chunking, immediate extractive summary, key points with source-page references, and optional AI summary.
- **Cited chat:** ask questions over a single indexed document. Cosine similarity and PostgreSQL full-text search combine to rank candidate excerpts. Cloud answers require validated verbatim citations; the app abstains when relevant evidence or exact quote support is missing.
- **Evidence workspace:** inspect the original source-page chunks and highlight the exact cited quote.
- **Agent workflow:** select 2–5 related vendor documents, extract labeled invoice/PO fields and totals, compare same-currency amounts using integer minor units, flag missing/mismatched amounts, review proposed actions, and export CSV.
- **Private workspaces:** username/password accounts, salted scrypt verification, HttpOnly sessions, owner-scoped database access and RLS, deletion of documents with associated chunks/messages.
- **Performance:** small quantized embedding model, batched worker execution, document hash deduplication, bounded context, fixed usage caps. Session dashboard reports observed model/retrieval latency and API token counts, not invented benchmark metrics.
- **Theme & mobile:** refined off-white and deep-teal dark mode, accessible controls, restrained motion and responsive chat composer.

## Verified deployment and tests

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

Try it yourself: create a demo account, enable AI if you consent to sending selected excerpts to Groq, then click **Try sample**. Ask “What is the invoice total?” inside the Invoice-2041.txt workspace and open its citation. In **Agent workflows**, select both documents and run reconciliation.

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
| REGISTRATION_CODE | Optional new-account access code |

Never commit .env.local, DB passwords, API keys, or actual private documents.

```bash
npm test
npm run build
npm start
```

## Retrieval details and cost controls

Normalized 384-dimensional query embedding, cosine similarity, and full-text ranking provide a hybrid ranker. At most six passages are passed to the answer formatter, capped at approximately 6,500 characters. The cosine threshold supports abstention but isn't calibrated on a labeled benchmark. Exact quote checks confirm cited text exists, not that every generated claim is necessarily correct. Long-document summaries sample distributed chunks and are not exhaustive.

Compact JSON is used for current small structured payloads. TOON could reduce repeated metadata in larger arrays, but is not enabled without a measured tokenizer comparison showing benefit. Global daily and per-account caps bound provider usage. Free-tier quotas can change; no paid upgrades are required for the tested demo.

## HTTP API

All document routes require authenticated user sessions. Owner identity derives server-side from the token-hash lookup, not any client parameter.

| Method | Route | Function |
|---|---|---|
| POST | /api/auth/signup, /api/auth/login | Create account/sign in |
| GET | /api/auth/me | Session check |
| POST | /api/auth/logout | Revoke session |
| GET/POST | /api/documents | List/insert indexed documents |
| DELETE | /api/documents/:id | Delete document and associations |
| GET | /api/documents/:id/messages | Retrieve conversation |
| GET | /api/documents/:id/evidence?page=1 | Inspect page text |
| POST | /api/documents/:id/chat | Retrieval-grounded answer |
| POST | /api/documents/:id/cloud-summary | Explicitly opt-in AI summary |
| POST | /api/workflow | Reconcile selected documents |
| GET | /api/health | Configuration readiness (not connectivity) |

## Limitations

- Searchable PDF and TXT only; scanned PDF OCR, DOCX, Excel ingestion and PDF binary viewing are not yet implemented. The deployed end-to-end smoke test used the built-in synthetic TXT pair; PDF parsing is implemented but not separately verified in that live run.
- Browser model downloads on first use, so initial latency depends on network and hardware. Avoid treating first-load speed as benchmarked.
- Max 4 MB, 60 pages, 80 chunks and 15 documents per account; quotas limit authentication, ingestion, chat and reconciliation.
- Reconciliation is deterministic pattern extraction for labeled totals, not a universal financial parser; all decisions require human review.
- No account recovery/email verification. Avoid confidential documents in a portfolio demo. Uploaded text/chunks persist in PostgreSQL until owner deletion; chat history is removed with document. User-uploaded content is not written to application logs.
- No external execution, approval automation or persisted audit checklist. Review decisions are edited and exported locally.

## Repository history and credits

Original FastAPI/FAISS/Streamlit implementation from the same repository is preserved under [legacy-python](legacy-python/README.md), with Git history intact.

Built with open-source [Next.js](https://nextjs.org/), [PDF.js](https://github.com/mozilla/pdf.js), [Transformers.js](https://github.com/huggingface/transformers.js), [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), [pgvector](https://github.com/pgvector/pgvector), and [Lucide](https://lucide.dev/). Hosted with [Vercel](https://vercel.com/) and [Neon](https://neon.com/); optional inference via [GroqCloud](https://console.groq.com/docs).

---

**DocOps** — Evidence first. Insights next. Actions always reviewed.
