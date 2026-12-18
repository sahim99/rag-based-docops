import {randomBytes,scrypt as rawScrypt,timingSafeEqual,createHash} from 'node:crypto';import {promisify} from 'node:util';import {db} from './db.js';
const scrypt=promisify(rawScrypt), COOKIE='docops_session';
export const hash=s=>createHash('sha256').update(s).digest('hex');
export async function passwordHash(p){const salt=randomBytes(16).toString('hex');const key=await scrypt(p,salt,64);return salt+':'+key.toString('hex')}
export async function verifyPassword(p,stored){if(typeof stored!=='string')return false;const [salt,key]=stored.split(':');if(!salt||!key)return false;const actual=await scrypt(p,salt,64),expected=Buffer.from(key,'hex');return actual.length===expected.length&&timingSafeEqual(actual,expected)}
export function cookieToken(req){return req.cookies.get(COOKIE)?.value??''}
export async function owner(req){const token=cookieToken(req);if(!/^[0-9a-f]{64}$/.test(token))return null;const sql=db();const rows=await sql`SELECT u.id,u.username FROM docops_sessions s JOIN docops_users u ON s.user_id=u.id WHERE s.token_hash=${hash(token)} AND expires_at>now()`;return rows[0]??null}
export async function startSession(user,response){const token=randomBytes(32).toString('hex');const sql=db();await sql`INSERT INTO docops_sessions(token_hash,user_id,expires_at) VALUES (${hash(token)},${user.id}, now()+interval '7 days')`;response.cookies.set(COOKIE,token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:604800});return response}
export async function endSession(req,response){const token=cookieToken(req);if(token)await db()`DELETE FROM docops_sessions WHERE token_hash=${hash(token)}`;response.cookies.set(COOKIE,'',{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:0});return response}
