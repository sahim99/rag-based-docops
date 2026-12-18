BEGIN;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS docops_users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text NOT NULL UNIQUE,
 password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS docops_sessions (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES docops_users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS docops_sessions_user_idx ON docops_sessions(user_id);
CREATE TABLE IF NOT EXISTS docops_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES docops_users(id) ON DELETE CASCADE,
 name text NOT NULL, sha256 text NOT NULL, page_count integer NOT NULL CHECK(page_count > 0),
 summary jsonb, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id,sha256), UNIQUE(id,owner_id)
);
CREATE TABLE IF NOT EXISTS docops_chunks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), document_id uuid NOT NULL, owner_id uuid NOT NULL,
 page integer NOT NULL CHECK(page > 0), ordinal integer NOT NULL CHECK(ordinal >= 0), content text NOT NULL,
 embedding vector(384) NOT NULL, search tsvector GENERATED ALWAYS AS (to_tsvector('english',content)) STORED,
 FOREIGN KEY(document_id,owner_id) REFERENCES docops_documents(id,owner_id) ON DELETE CASCADE,
 UNIQUE(document_id,ordinal)
);
CREATE INDEX IF NOT EXISTS docops_chunk_doc_idx ON docops_chunks(owner_id,document_id);
CREATE INDEX IF NOT EXISTS docops_chunk_search_idx ON docops_chunks USING GIN(search);
CREATE TABLE IF NOT EXISTS docops_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL, document_id uuid NOT NULL,
 role text NOT NULL CHECK(role IN ('user','assistant')), content text NOT NULL, citations jsonb NOT NULL DEFAULT '[]',
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(document_id,owner_id) REFERENCES docops_documents(id,owner_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS docops_messages_doc_idx ON docops_messages(owner_id,document_id,created_at);
CREATE TABLE IF NOT EXISTS docops_rate_limits (
 scope text NOT NULL, window_start timestamptz NOT NULL, count integer NOT NULL DEFAULT 1 CHECK (count > 0),
 PRIMARY KEY(scope,window_start)
);
REVOKE ALL ON docops_users,docops_sessions,docops_documents,docops_chunks,docops_messages,docops_rate_limits FROM PUBLIC;
ALTER TABLE docops_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE docops_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE docops_messages ENABLE ROW LEVEL SECURITY;
-- The private server-only owner connects after authenticating session hashes. RLS blocks non-owners by default.
-- Every application read/write additionally scopes by the authenticated owner_id; combined foreign keys prevent cross-owner joins.
COMMIT;
