import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {db,scoped} from './db.js';
export const GUEST_COOKIE='__Host-docops_guest', ACCOUNT_COOKIE='__Host-docops_google';
const GUEST_MARKER='guest-v1-disabled', ACCOUNT_MARKER='google-v1-disabled';
const production=()=>process.env.NODE_ENV==='production';
// Host-prefixed cookies are mandatory in HTTPS production; an unprefixed cookie is used only on localhost.
const cookieName=(name)=>production()?name:name.replace('__Host-','');
const options=(age)=>({httpOnly:true,secure:production(),sameSite:'strict',path:'/',maxAge:age});
export const hash=s=>createHash('sha256').update(s).digest('hex');
export const guestName=()=>`guest_${randomBytes(16).toString('hex')}`;
export const validGuestName=s=>typeof s==='string'&&/^guest_[0-9a-f]{32}$/.test(s);
export const validAccountName=s=>typeof s==='string'&&/^google_[0-9a-f]{64}$/.test(s);
export const validToken=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
export const cookieToken=(req,name)=>req.cookies.get(cookieName(name))?.value??'';
export function equalToken(a,b){if(typeof a!=='string'||typeof b!=='string'||!a.length||a.length!==b.length)return false;const left=Buffer.from(a),right=Buffer.from(b);return left.length===right.length&&timingSafeEqual(left,right)}
async function findOwner(req,cookie,marker,validName){
 const token=cookieToken(req,cookie);if(!validToken(token))return null;
 const sql=db();const rows=await sql`SELECT u.id,u.username FROM docops_sessions s JOIN docops_users u ON s.user_id=u.id WHERE s.token_hash=${hash(token)} AND s.expires_at>now() AND u.password_hash=${marker}`;
 return rows[0]&&validName(rows[0].username)?{id:rows[0].id}:null;
}
export const guestOwner=req=>findOwner(req,GUEST_COOKIE,GUEST_MARKER,validGuestName);
export const accountOwner=req=>findOwner(req,ACCOUNT_COOKIE,ACCOUNT_MARKER,validAccountName);
export async function startGuest(response){
 const sql=db();const name=guestName(),token=randomBytes(32).toString('hex');
 await sql.transaction([
   sql`INSERT INTO docops_users(username,password_hash) VALUES (${name},${GUEST_MARKER})`,
   sql`INSERT INTO docops_sessions(token_hash,user_id,expires_at) SELECT ${hash(token)},id,now()+interval '24 hours' FROM docops_users WHERE username=${name} AND password_hash=${GUEST_MARKER}`
 ]);
 response.cookies.set(cookieName(GUEST_COOKIE),token,options(86400));return response;
}
// Only expired guest sessions are eligible. Existing password accounts and Google accounts are never selected.
// Opportunistically remove their document data and expired session; immutable anonymous owner rows remain.
export async function pruneExpiredGuests(){
 const sql=db();const rows=await sql`SELECT u.id,u.username,s.token_hash FROM docops_sessions s JOIN docops_users u ON u.id=s.user_id WHERE u.password_hash=${GUEST_MARKER} AND s.expires_at<=now() ORDER BY s.expires_at LIMIT 10`;
 for(const row of rows){if(!validGuestName(row.username))continue;
  await scoped(row.id, q=>[q`DELETE FROM docops_documents WHERE owner_id=${row.id}`,q`DELETE FROM docops_sessions WHERE token_hash=${row.token_hash} AND user_id=${row.id} AND expires_at<=now()`]);
 }
}
export async function clearGuest(req,response){
 const owner=await guestOwner(req),token=cookieToken(req,GUEST_COOKIE);
 if(owner&&validToken(token))await scoped(owner.id,sql=>[sql`DELETE FROM docops_documents WHERE owner_id=${owner.id}`,sql`DELETE FROM docops_sessions WHERE token_hash=${hash(token)} AND user_id=${owner.id}`]);
 response.cookies.set(cookieName(GUEST_COOKIE),'',options(0));return response;
}
export async function startGoogleAccount(sub,response){
 const sql=db(),name='google_'+hash('google:'+sub),token=randomBytes(32).toString('hex');
 await sql.transaction([sql`INSERT INTO docops_users(username,password_hash) VALUES (${name},${ACCOUNT_MARKER}) ON CONFLICT(username) DO NOTHING`,sql`INSERT INTO docops_sessions(token_hash,user_id,expires_at) SELECT ${hash(token)},id,now()+interval '7 days' FROM docops_users WHERE username=${name} AND password_hash=${ACCOUNT_MARKER}`]);
 response.cookies.set(cookieName(ACCOUNT_COOKIE),token,options(604800));return response;
}
export async function endGoogleAccount(req,response){
 const owner=await accountOwner(req),token=cookieToken(req,ACCOUNT_COOKIE);
 if(owner&&validToken(token))await db()`DELETE FROM docops_sessions WHERE token_hash=${hash(token)} AND user_id=${owner.id}`;
 response.cookies.set(cookieName(ACCOUNT_COOKIE),'',options(0));return response;
}
