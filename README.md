# RAG-based DocOps
**Turn documents into action.**

DocOps is a document-intelligence workspace built with Next.js, PostgreSQL + pgvector, browser-side semantic embeddings, and optional Groq-powered grounded AI. It turns uploaded PDF and TXT documents into concise summaries, source-backed chat, and human-reviewable reconciliation checklists.

> **Status:** This is a portfolio prototype, not a production financial or legal review system. Deployment link and screenshots will be added after verification. The original Python/FastAPI/FAISS implementation is preserved in [legacy-python](legacy-python/README.md).

## Product workflows

- **Document overview:** PDF/TXT upload, page-aware chunking, an immediate extractive summary, key points with source-page references, and optional AI summary.
- **Cited chat:** ask questions over a single indexed document. Cosine similarity and PostgreSQL full-text search combine to rank candidate excerpts. Cloud answers are checked for verbatim citation quotes; abstention occurs when no retrieved evidence clears the retrieval threshold or no citations can be validated.
- **Evidence panel:** inspect original page-text chunks and highlight the selected exact quote.
- **Agent workflow:** select 2–5 related vendor documents, extract labeled invoice/PO fields and totals, compare same-currency amounts using integer minor units, flag missing/mismatched amounts, review actions, and export CSV.
- **Private workspaces:** username/password accounts, salted scrypt verification, HttpOnly sessions, owner-scoped database access and RLS, deletion of documents with associated chunks and messages.
- **Performance:** small quantized embedding model, batched worker execution, document hash deduplication, bounded context and daily AI call caps. Session dashboard reports observed model/retrieval latency and API token counts, not invented benchmark results.
- **Theme & mobile:** refined off-white default, deep teal dark mode, accessible controls, restrained motion and a responsive chat composer.

## Architecture

```mermaid
flowchart LR
  A[Browser: Next.js workspace] --> B[PDF.js or TXT parser]
  B --> C[Page-aware chunks]
  C --> D[Transformer worker: MiniLM 384d]
  D --> E[Authenticated Next.js API]
  E --> F[(Neon Postgres + pgvector)]
  G[Question + embedding] --> E
  E --> H[Vector + lexical retrieval]
  H --> I[Extractive evidence response]
  H --> J[Groq AI — explicit opt-in]
  I --> K[Cited answer / source panel]
  J --> L[Exact quote verification]
  L --> K
  F --> M[Field extraction + deterministic comparison]
  M --> N[Review checklist + CSV export]
```

The browser extracts document text and computes embeddings with **Xenova/all-MiniLM-L6-v2** (384 dimensions). A backend stores only parsed chunks, embeddings and workspace metadata, not the original PDF binary. PostgreSQL stores all app records in a dedicated Neon project. When the user enables AI, selected excerpts and questions reach Groq; the entire original file is not sent. Extractive mode remains available. This is not a guarantee that an external provider does not retain submitted data; consult its policies before uploading sensitive documents.

### Tech stack

| Layer | Technology |
|---|---|
| UI / server routes | Next.js 15, React 19, Lucide icons |
| PDF text | PDF.js worker |
| Embeddings | Transformers.js, MiniLM, WASM worker |
| Data | Neon PostgreSQL, pgvector, generated tsvector, RLS |
| Model | Groq OpenAI-compatible API, configurable supported model |
| Tests | Node test runner; browser and deployment smoke checks below |

## Local development

Node.js 20+ recommended. The dependency configuration disables install scripts because browser-side inference does not require server-native CUDA binaries. The build command explicitly copies PDF.js's browser worker.

```bash
git clone https://github.com/sahim99/rag-based-docops.git
cd rag-based-docops
npm ci
cp .env.example .env.local
npm run dev
```

Provision a PostgreSQL database with pgvector and apply the versioned SQL migrations using an owner account. Create a restricted **docops_runtime** login role before applying migration 002. Verify that the runtime role is neither a superuser nor a member of a role that bypasses RLS. Review migration 003 against your provider's memberships; never apply this project-specific setup to an unrelated application database.

Configure the app's environment:

| Variable | Purpose |
|---|---|
| DATABASE_URL | Runtime role's pooled Neon connection; required, server only |
| GROQ_API_KEY | Dedicated application key; optional, server only |
| GROQ_MODEL | Supported model ID; default openai/gpt-oss-20b |
| REGISTRATION_CODE | Optional access code for new account registration |

Do not commit .env.local, database passwords, provider keys or actual user documents.

```bash
npm test
npm run build
npm start
```

## Retrieval details

Normalized 384-dimension query embedding, pgvector cosine similarity, and lexical ranking provide a hybrid ranking. Up to six retrieved passages are passed to the answer formatter; evidence context is capped at approximately 6,500 characters. A conservative cosine threshold permits explicit abstention, but threshold calibration has not yet been validated on a labeled evaluation corpus. Exact quote checking verifies that citations exist in evidence, not that every answer claim is necessarily correct. For long documents, summary mode samples distributed chunks; it is not exhaustive.

We use compact JSON for the current small structured payload. TOON could reduce repeated metadata in larger uniform arrays, but it is not enabled without a measured tokenizer comparison showing a benefit. The code keeps provider costs bounded by a global daily call cap and per-account request limits. Actual free-tier quotas may change; avoid paid upgrades without explicit approval.

## HTTP API

All document routes require an authenticated user session. Owner identity is derived on the server from the token-hash lookup; it is not supplied by the client.

| Method | Route | Function |
|---|---|---|
| POST | /api/auth/signup, /api/auth/login | Create account / sign in |
| GET | /api/auth/me | Session check |
| POST | /api/auth/logout | Revoke session |
| GET / POST | /api/documents | List / insert indexed documents |
| DELETE | /api/documents/:id | Delete document and associated records |
| GET | /api/documents/:id/messages | Retrieve conversation |
| GET | /api/documents/:id/evidence?page=1 | Inspect page text |
| POST | /api/documents/:id/chat | Retrieve and format grounded answer |
| POST | /api/documents/:id/cloud-summary | Explicitly opt-in AI summary |
| POST | /api/workflow | Reconcile selected documents |
| GET | /api/health | Configuration readiness (not connectivity) |

## Validation and limitations

The deterministic unit suite covers page mapping, normalized embedding validation, exact-quote verification, extractive summary provenance, decimal-safe currency comparisons, mismatched currency rejection, CSV escaping, and distributed summary sampling. Run the same suite locally or in CI.

- Searchable PDF and TXT only; scanned PDF OCR, DOCX, Excel ingestion and PDF binary viewing are not yet implemented.
- Browser embedding model loads on first use, so initial download may take time, and slow devices may struggle. Avoid implying first-load speed before measuring.
- Max 4 MB, 60 pages, 80 chunks, 15 documents per account. Separate quotas cover auth, ingest, chat, AI and reconciliation.
- Workflow uses deterministic patterns for explicitly labeled totals; it is not a universal financial parser. Data extraction and comparison require human review.
- No account recovery/email verification. Use trusted access, and avoid uploading confidential documents to a portfolio deployment.
- Raw uploaded text and extracted chunks are stored in PostgreSQL until the owner deletes the document. Chat history is deleted with that document. User-uploaded content is not written to application logs.
- No automatic external execution or approvals. Checklist decisions are editable in the browser and exported; not persisted as an audit system.

## Credits

Built with open-source [Next.js](https://nextjs.org/), [PDF.js](https://github.com/mozilla/pdf.js), [Transformers.js](https://github.com/huggingface/transformers.js), [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), [pgvector](https://github.com/pgvector/pgvector) and [Lucide](https://lucide.dev/). Database hosted on [Neon](https://neon.com/); optional LLM inference via [GroqCloud](https://console.groq.com/docs). Original Python application and original history remain intact.

---

**DocOps** — Evidence first. Insights next. Actions always reviewed.
