import {randomUUID} from "node:crypto";
import {NextResponse} from 'next/server';
import {db,scoped,limited} from '../../../lib/db.js';
import {hash,guestOwner,accountOwner,startGuest,clearGuest,pruneExpiredGuests,startGoogleAccount,endGoogleAccount} from '../../../lib/auth.js';
import {googleReady,googleStart,googleIdentity,clearOAuth,oauthHome} from '../../../lib/google.js';
import {answerFromDocument,candidateEvidence,checkAIAnswer,followupQuery} from '../../../lib/qa.js';
import {vectorString,evidenceContext,validateCitations,MAX_CHUNKS,MAX_PAGES,privateSummary,selectSummaryChunks,compareDocuments} from '../../../lib/core.js';
import {generate,UNSAFE_DOC} from '../../../lib/llm.js';
export const runtime='nodejs',maxDuration=60,dynamic='force-dynamic';
const json=(data,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const fail=(message,status=400)=>json({error:message},status);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
const clean=s=>String(s??'').trim();
const MAX_BODY=3*1024*1024;
const docFields='id,name,page_count,summary,created_at';
async function body(req){const n=Number(req.headers.get('content-length')||0);if(n>MAX_BODY)throw Error('Request too large');const txt=await req.text();if(txt.length>MAX_BODY)throw Error('Request too large');return JSON.parse(txt)}
function ipKey(req){return hash((req.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim()).slice(0,32)}
function sameOrigin(req){
 if(req.headers.get('sec-fetch-site')==='cross-site')return false;
 const actual=req.headers.get('origin');
 if(!actual)return true; // non-browser API clients; browser sessions are SameSite=Strict
 try{
  const origin=new URL(actual),expected=new URL(req.url);
  const host=req.headers.get('host')||expected.host;
  const local=/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host);
  return origin.host===host && (origin.protocol==='https:'||(local&&origin.protocol==='http:'));
 }catch{return false}
}
async function getDoc(user,id){const [rows]=await scoped(user.id,sql=>[sql`SELECT id,name,page_count,summary,created_at FROM docops_documents WHERE owner_id=${user.id} AND id=${id}`]);return rows[0];}
async function storedChunks(user,id){const [rows]=await scoped(user.id,sql=>[sql`SELECT c.content,c.page,d.name FROM docops_chunks c JOIN docops_documents d ON (c.document_id,c.owner_id)=(d.id,d.owner_id) WHERE c.owner_id=${user.id} AND d.id=${id} ORDER BY c.ordinal LIMIT 80`]);return rows}
async function ingest(user,b){
 const name=clean(b.name).slice(0,160),sha=clean(b.sha256);const pageCount=Number(b.pageCount),chunks=b.chunks;
 if(!name||!/^[0-9a-f]{64}$/.test(sha)||!Number.isInteger(pageCount)||pageCount<1||pageCount>MAX_PAGES||!Array.isArray(chunks)||!chunks.length||chunks.length>MAX_CHUNKS)return fail('Invalid document payload');
 const normalized=chunks.map((c,i)=>{if(!Number.isInteger(c.page)||c.page<1||c.page>pageCount||typeof c.content!=='string'||!c.content.trim()||c.content.length>1000||c.ordinal!==i)throw Error('Invalid page or text chunk');return{...c,content:c.content.trim(),embedding:vectorString(c.embedding)}});
 const [prior,count]=await scoped(user.id,sql=>[sql`SELECT id,name,page_count,summary,created_at FROM docops_documents WHERE owner_id=${user.id} AND sha256=${sha}`,sql`SELECT count(*)::int AS count FROM docops_documents WHERE owner_id=${user.id}`]);
 if(prior.length)return json({document:prior[0],cached:true});
 if(count[0].count>=15)return fail('Workspace holds up to 15 documents. Remove one before uploading.',429);
 if(!await limited('ingest:'+user.id,6,60)||!await limited('ingest:global',100,1440))return fail('Document upload quota reached',429);
 const summary=privateSummary(normalized.map(r=>({...r,name})));let newId=randomUUID();
 const [doc]=await scoped(user.id,sql=>[
 sql`INSERT INTO docops_documents(id,owner_id,name,sha256,page_count,summary) VALUES (${newId},${user.id},${name},${sha},${pageCount},${JSON.stringify(summary)}::jsonb) RETURNING id,name,page_count,summary,created_at`,
 ...normalized.map(c=>sql`INSERT INTO docops_chunks(document_id,owner_id,page,ordinal,content,embedding) VALUES (${newId},${user.id},${c.page},${c.ordinal},${c.content},${c.embedding}::vector)`)
 ]);
 return json({document:doc[0]},201);
}
async function chat(user,id,b){
 const question=clean(b.question).slice(0,1000);if(!question)return fail('Enter a question');
 if(!await getDoc(user,id))return fail('Document not found',404);
 if(!await limited('chat:'+user.id,35,60))return fail('Chat quota reached',429);
 const vector=vectorString(b.embedding);const start=Date.now();
 const [rows,prior]=await scoped(user.id,sql=>[
 sql`SELECT c.page,c.content,d.name,c.ordinal,1-(c.embedding <=> ${vector}::vector) AS semantic,ts_rank(c.search,websearch_to_tsquery('english',${question})) AS lexical
 FROM docops_chunks c JOIN docops_documents d ON (c.document_id,c.owner_id)=(d.id,d.owner_id) WHERE c.owner_id=${user.id} AND c.document_id=${id} ORDER BY c.ordinal LIMIT 80`,
 sql`SELECT content FROM docops_messages WHERE owner_id=${user.id} AND document_id=${id} AND role='user' ORDER BY created_at DESC LIMIT 1`]);
 const previous=prior[0]?.content??'';
 const ranked=rows.filter(r=>Number(r.semantic)>=0.30||Number(r.lexical)>0)
  .sort((a,b)=>(Number(b.semantic)-Number(a.semantic))*.75+(Math.min(1,Number(b.lexical)*4)-Math.min(1,Number(a.lexical)*4))*.25).slice(0,6);
 let {answer,citations}=answerFromDocument(question,rows,ranked,previous);
 let metrics={latencyMs:Date.now()-start,mode:'private-extractive',retrieved:citations.length};
 if(b.cloud===true){
  const items=candidateEvidence(question,rows,ranked,previous);
  if(items.length){
   try{
    const generated=await generate(UNSAFE_DOC+' Answer the latest question only with supplied evidence. Earlier question context may resolve references, but is not evidence. Return {"answer":"direct natural-language answer using [1] source markers beside each factual claim","citations":[{"id":1,"quote":"verbatim exact source excerpt"}]}. If unsupported, say so with no citations. For calculations, identify evidence for every input and show the arithmetic.',{question:followupQuery(question,previous),evidence:items},650);
    const verified=validateCitations(generated.result.citations,items), candidate=clean(generated.result.answer).slice(0,3500);
    if(checkAIAnswer(candidate,verified)){answer=candidate;citations=verified;}
    else if(citations.length){answer="AI couldn’t verify a synthesized answer. "+answer;}
    metrics={...generated.metrics,mode:'cloud-opt-in',retrieved:items.length};
   }catch{
    const fallback=answerFromDocument(question,rows,ranked,previous);
    answer='AI assist is temporarily unavailable. '+fallback.answer;citations=fallback.citations;
   }
  }
 }
 await scoped(user.id,sql=>[sql`INSERT INTO docops_messages(owner_id,document_id,role,content) VALUES (${user.id},${id},'user',${question})`,sql`INSERT INTO docops_messages(owner_id,document_id,role,content,citations) VALUES (${user.id},${id},'assistant',${answer},${JSON.stringify(citations)}::jsonb)`]);
 return json({answer,citations,metrics});
}
async function cloudSummary(user,id){if(!await limited('summary:'+user.id,10,60))return fail('AI summary quota reached',429);const doc=await getDoc(user,id);if(!doc)return fail('Document not found',404);
 const rows=await storedChunks(user,id),items=evidenceContext(selectSummaryChunks(rows,7));
 const {result,metrics}=await generate(UNSAFE_DOC+' Summarize the sampled evidence. Return {"summary":"brief answer","points":[{"id":1,"quote":"exact evidence quote"}]}. No unsupported claims.',{evidence:items},500);
 const points=validateCitations(result.points,items);if(!points.length)return fail('The AI summary had no verifiable source excerpts',422);
 const summary={summary:clean(result.summary).slice(0,1000),points,mode:'cloud-opt-in',sampled:rows.length>7,metrics};
 await scoped(user.id,sql=>[sql`UPDATE docops_documents SET summary=${JSON.stringify(summary)}::jsonb WHERE id=${id} AND owner_id=${user.id}`]);return json({summary})}
async function workflow(owners,b){let ids=b.documentIds;if(!Array.isArray(ids)||ids.length<2||ids.length>5||!ids.every(uuid)||new Set(ids).size!==ids.length)return fail('Select 2–5 distinct documents');if(!await limited('workflow:'+(owners.guest??owners.account).id,12,60))return fail('Workflow quota reached',429);
 const groups=[];for(const id of ids){const user=await documentOwner(owners,id);if(!user)return fail('Document not found',404);const doc=await getDoc(user,id);groups.push({name:doc.name,rows:await storedChunks(user,id)})}
 return json({steps:['Extract labeled fields','Compare explicit totals','Verify exact source evidence','Prepare review checklist'],...compareDocuments(groups)});
}
async function documentOwner(owners,id){
 if(owners.guest&&await getDoc(owners.guest,id))return owners.guest;
 if(owners.account&&await getDoc(owners.account,id))return owners.account;
 return null;
}
async function saveDocument(guest,account,id){
 if(!account)return fail('Google sign-in is required to save documents.',401);
 if(await getDoc(account,id))return json({document:{...(await getDoc(account,id)),saved:true},cached:true});
 if(!guest)return fail('Document not found or guest session expired',404);
 const [docs,chunks,messages]=await scoped(guest.id,sql=>[
  sql`SELECT name,sha256,page_count,summary FROM docops_documents WHERE owner_id=${guest.id} AND id=${id}`,
  sql`SELECT page,ordinal,content,embedding::text AS embedding FROM docops_chunks WHERE owner_id=${guest.id} AND document_id=${id} ORDER BY ordinal LIMIT 80`,
  sql`SELECT role,content,citations FROM docops_messages WHERE owner_id=${guest.id} AND document_id=${id} ORDER BY created_at LIMIT 100`
 ]);
 const d=docs[0];if(!d||!chunks.length)return fail('Document not found',404);
 const [existing,count]=await scoped(account.id,sql=>[sql`SELECT id,name,page_count,summary,created_at FROM docops_documents WHERE owner_id=${account.id} AND sha256=${d.sha256}`,sql`SELECT count(*)::int AS count FROM docops_documents WHERE owner_id=${account.id}`]);
 if(existing.length)return json({document:{...existing[0],saved:true},cached:true});
 if(count[0].count>=15)return fail('Saved workspace holds up to 15 documents. Remove one before saving.',429);
 if(!await limited('save:'+account.id,12,60)||!await limited('save:global',100,1440))return fail('Save quota reached',429);
 const newId=randomUUID();
 try{
 const [rows]=await scoped(account.id,sql=>[
  sql`INSERT INTO docops_documents(id,owner_id,name,sha256,page_count,summary) VALUES (${newId},${account.id},${d.name},${d.sha256},${d.page_count},${JSON.stringify(d.summary)}::jsonb) RETURNING id,name,page_count,summary,created_at`,
  ...chunks.map(c=>sql`INSERT INTO docops_chunks(document_id,owner_id,page,ordinal,content,embedding) VALUES (${newId},${account.id},${c.page},${c.ordinal},${c.content},${c.embedding}::vector)`),
  ...messages.map(m=>sql`INSERT INTO docops_messages(owner_id,document_id,role,content,citations) VALUES (${account.id},${newId},${m.role},${m.content},${JSON.stringify(m.citations)}::jsonb)`)
 ]);
 return json({document:{...rows[0],saved:true}},201);
 }catch(e){if(e.code==='23505'){const [rows]=await scoped(account.id,sql=>[sql`SELECT id,name,page_count,summary,created_at FROM docops_documents WHERE owner_id=${account.id} AND sha256=${d.sha256}`]);if(rows.length)return json({document:{...rows[0],saved:true},cached:true})}throw e}
}
async function handle(req,{params}){try{
 const segments=(await params).path??[],[section,id,action]=segments;const method=req.method;
 if(method!=='GET'&&!sameOrigin(req))return fail('Cross-origin request denied',403);
 if(method==='GET'&&section==='health')return json({status:'ok',databaseConfigured:!!process.env.DATABASE_URL,cloudConfigured:!!process.env.GROQ_API_KEY,googleConfigured:googleReady(),privacyDefault:'private',guestMode:true});
 // The old username/password routes and cookie are deliberately never consulted.
 if(section==='auth')return fail('Legacy account access is not available in this workspace',410);
 if(section==='google'&&id==='start'&&method==='GET'){
  if(!googleReady())return fail('Google sign-in is not configured',503);
  if(!await limited('oauth:'+ipKey(req),12,60))return fail('Google sign-in limit reached',429);
  return googleStart(new NextResponse(null,{status:302,headers:{'Cache-Control':'private, no-store'}}));
 }
 if(section==='google'&&id==='callback'&&method==='GET'){
  if(!googleReady())return fail('Google sign-in is not configured',503);
  let url=oauthHome();try{const sub=await googleIdentity(req);url.searchParams.set('google','connected');return clearOAuth(await startGoogleAccount(sub,NextResponse.redirect(url)))}catch{url.searchParams.set('google','cancelled');return clearOAuth(NextResponse.redirect(url))}
 }
 if(section==='google'&&id==='logout'&&method==='POST')return endGoogleAccount(req,json({ok:true}));
 const guest=await guestOwner(req),account=await accountOwner(req),owners={guest,account};
 if(section==='session'&&method==='GET'&&!id)return json({guest:!!guest,account:!!account,googleConfigured:googleReady()});
 if(section==='session'&&id==='guest'&&method==='POST'){
   if(guest)return json({guest:true});
   if(!await limited('guest:ip:'+ipKey(req),12,1440)||!await limited('guest:global',100,1440))return fail('Guest workspace limit reached. Try again later.',429);
   // Clean up only expired, marker-constrained anonymous owners, in bounded batches.
   await pruneExpiredGuests().catch(()=>{});return startGuest(json({guest:true},201));
 }
 if(section==='session'&&id==='clear'&&method==='POST')return clearGuest(req,json({ok:true}));
 if(method==='GET'&&section==='documents'&&!id){
  if(!guest&&!account)return json({documents:[]});
  const list=async (user,saved)=>{if(!user)return [];const [rows]=await scoped(user.id,sql=>[sql`SELECT id,name,page_count,summary,created_at FROM docops_documents WHERE owner_id=${user.id} ORDER BY created_at DESC LIMIT 15`]);return rows.map(d=>({...d,saved}))};
  const groups=await Promise.all([list(guest,false),list(account,true)]);return json({documents:groups.flat()});
 }
 if(method==='POST'&&section==='documents'&&!id){if(!guest)return fail('Guest session expired. Start a new upload.',401);if(!await limited('ingest-request:'+ipKey(req),30,60))return fail('Upload limit reached',429);return ingest(guest,await body(req));}
 if(method==='POST'&&section==='workflow'){if(!guest&&!account)return fail('Workspace is empty',401);return workflow(owners,await body(req));}
 if(section==='documents'&&uuid(id)){
 if(method==='POST'&&action==='save')return saveDocument(guest,account,id);
 if(!guest&&!account)return fail('Document not found',404);
 const user=await documentOwner(owners,id);if(!user)return fail('Document not found',404);
 if(method==='GET'&&action==='messages'){if(!await getDoc(user,id))return fail('Document not found',404);const [rows]=await scoped(user.id,sql=>[sql`SELECT role,content,citations,created_at FROM docops_messages WHERE owner_id=${user.id} AND document_id=${id} ORDER BY created_at LIMIT 100`]);return json({messages:rows})}
 if(method==='GET'&&action==='evidence'){let page=Number(req.nextUrl.searchParams.get('page'));if(!Number.isInteger(page)||page<1)return fail('Invalid page');const [rows]=await scoped(user.id,sql=>[sql`SELECT c.content,c.page,d.name FROM docops_chunks c JOIN docops_documents d ON (c.document_id,c.owner_id)=(d.id,d.owner_id) WHERE c.owner_id=${user.id} AND c.document_id=${id} AND c.page=${page} ORDER BY c.ordinal`]);return rows.length?json({chunks:rows}):fail('Page not found',404)}
 if(method==='POST'&&action==='chat')return chat(user,id,await body(req));
 if(method==='POST'&&action==='cloud-summary'){let b=await body(req);if(b.cloud!==true)return fail('Explicit cloud opt-in required');return cloudSummary(user,id)}
 if(method==='DELETE'&&!action){const [rows]=await scoped(user.id,sql=>[sql`DELETE FROM docops_documents WHERE owner_id=${user.id} AND id=${id} RETURNING id`]);return rows.length?json({ok:true}):fail('Document not found',404)}
 }
 return fail('Route not found',404);
 }catch(e){let allowed=/^(Invalid|Request too large|Embedding|Groq model access|AI quota|Daily AI|AI provider|AI response)/.test(e.message);return fail(allowed?e.message:'Could not complete this request. Check configuration or retry.',allowed?400:500)}
}
export const GET=handle,POST=handle,DELETE=handle;
