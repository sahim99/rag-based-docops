import {OAuth2Client} from 'google-auth-library';
import {randomBytes} from 'node:crypto';
import {equalToken} from './auth.js';
const prod=()=>process.env.NODE_ENV==='production';
const txCookie=()=>prod()?'__Host-docops_oauth':'docops_oauth';
const cookieOptions=(maxAge)=>({httpOnly:true,secure:prod(),sameSite:'lax',path:'/',maxAge});
export const googleReady=()=>Boolean(process.env.GOOGLE_CLIENT_ID&&process.env.GOOGLE_CLIENT_SECRET&&process.env.GOOGLE_REDIRECT_URI);
const client=()=>new OAuth2Client(process.env.GOOGLE_CLIENT_ID,process.env.GOOGLE_CLIENT_SECRET,process.env.GOOGLE_REDIRECT_URI);
export const oauthHome=()=>new URL('/',process.env.GOOGLE_REDIRECT_URI);
export async function googleStart(response){
 const oauth=client();const state=randomBytes(32).toString('hex'),nonce=randomBytes(32).toString('hex');
 const {codeVerifier,codeChallenge}=await oauth.generateCodeVerifierAsync();
 const url=oauth.generateAuthUrl({access_type:'online',prompt:'select_account',scope:['openid'],state,nonce,code_challenge:codeChallenge,code_challenge_method:'S256'});
 response.headers.set('Location',url);
 response.cookies.set(txCookie(),Buffer.from(JSON.stringify({state,nonce,codeVerifier})).toString('base64url'),cookieOptions(600));return response;
}
export async function googleIdentity(req){
 const code=req.nextUrl.searchParams.get('code'),state=req.nextUrl.searchParams.get('state');let tx;
 try{tx=JSON.parse(Buffer.from(req.cookies.get(txCookie())?.value??'','base64url').toString('utf8'))}catch{throw Error('OAuth session unavailable')}
 if(!code||!equalToken(state,tx.state)||typeof tx.codeVerifier!=='string'||!tx.nonce)throw Error('OAuth state mismatch');
 const oauth=client();const {tokens}=await oauth.getToken({code,codeVerifier:tx.codeVerifier,redirect_uri:process.env.GOOGLE_REDIRECT_URI});
 if(!tokens.id_token)throw Error('Missing Google identity');
 const ticket=await oauth.verifyIdToken({idToken:tokens.id_token,audience:process.env.GOOGLE_CLIENT_ID});const payload=ticket.getPayload();
 if(!payload?.sub||!equalToken(payload.nonce,tx.nonce))throw Error('Google identity mismatch');
 return payload.sub;
}
export function clearOAuth(response){response.cookies.set(txCookie(),'',cookieOptions(0));return response}
