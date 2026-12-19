import {evidenceContext, extractFinance, moneyToMinor, selectSummaryChunks} from './core.js';

const common=new Set('about after also and are can could details does explain find from give has have how information into list many me of on or please provide says show is am be been being much any tell than that the their them then there these they this those to was were what when where which who why will with would you your document file'.split(' '));
const termList=s=>String(s).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
const lex=s=>[...new Set(termList(s).filter(w=>w.length>=2&&!common.has(w)))];
const key=w=>w.length>4?w.replace(/(?:ies|s)$/u,m=>m==='ies'?'y':''):w;
const equivalent=(a,b)=>a===b||key(a)===key(b);
const has=(words,term)=>words.some(w=>equivalent(w,term));
const tidy=s=>String(s??'').trim();
const nameWords=s=>termList(s.replace(/https?:\/\/[^\s]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,' '));
const nameRequest=q=>{
 const full=q.match(/^(?:please\s+)?(?:who\s+(?:is|was|are)\s+|tell me about\s+)([\p{L}][\p{L}\p{M}.'’-]*(?:\s+[\p{L}][\p{L}\p{M}.'’-]*){0,4}?)\s*[?.!]*$/iu);
 const status=q.match(/^how\s+is\s+([\p{L}][\p{L}\p{M}’'-]{4,})[?.!]*$/iu);
 const parts=lex((full||status)?.[1]||'').filter(x=>!['he','she','they','him','her','it','that','them'].includes(x));
 return {parts,status:!!status};
};
function matchName(parts,rows){
 if(parts.length!==1||parts[0].length<5)return parts;
 const short=parts[0];
 const sourceWords=new Set(rows.flatMap(row=>nameWords(row.content)));
 if(sourceWords.has(short))return parts;
 const first=rows.find(row=>row.page===1)?.content||'';
 const earlyHeader=first.split('\n').slice(0,4).join('\n').slice(0,280);
 const labeled=rows.flatMap(row=>[...row.content.matchAll(/\b(?:(?:full|candidate|applicant|author)\s+name|name)\s*:\s*([^\n.;]{1,100})/gi)].map(m=>m[1]));
 const candidates=new Set([earlyHeader,...labeled].flatMap(nameWords));
 const matches=[...candidates].filter(w=>/^\p{L}{7,40}$/u.test(w)&&w.startsWith(short)&&w.length>=short.length+2);
 return matches.length===1?[matches[0]]:parts;
}


export function followupQuery(question, previous=''){
 const q=tidy(question), p=tidy(previous).slice(0,300);
 if(!p||!/\b(?:he|she|his|her|they|their|it|its|those|that)\b/i.test(q))return q;
 if(/^\s*(?:who|what)\s+(?:is|are)\s+\S+\s*\??\s*$/i.test(q)&&!/\b(?:he|she|they|it|that)\b/i.test(q))return q;
 return q+'\nPrevious question: '+p;
}


const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const datePattern=/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|(?:\d{1,2}\s+)?(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:\d{1,2},?\s+)?\d{4})\b/ig;
function dateKey(s){
 let y,m,d=1,a;
 if((a=s.match(/^(\d{4})-(\d{2})-(\d{2})$/))){[,y,m,d]=a.map(Number);}
 else if((a=s.match(/^(?:(\d{1,2})\s+)?([a-z]+)\s+(?:(\d{1,2}),?\s+)?(\d{4})$/i))){
  if(a[1]&&a[3])return null;
  y=Number(a[4]);m=months.indexOf(a[2].slice(0,3).toLowerCase())+1;d=Number(a[1]||a[3]||1);
 }else return null; // Never guess month/day order or two-digit years.
 const date=new Date(Date.UTC(y,m-1,d));
 return date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d?date.getTime():null;
}
function arithmeticRequest(q){
 const clean=q.replace(/[?.!]+$/,'').replace(/^(?:please )?(?:what is |what's |calculate |compute |show me )?/i,'').replace(/^the /i,'');
 const patterns=[
 ['difference',/^difference between (.+?) and (.+)$/i],['compare',/^compare (.+?) (?:and|with|to|vs\.?) (.+)$/i],
 ['sum',/^(?:sum|combined total) of (.+?) and (.+)$/i],['sum',/^add (.+?) and (.+)$/i],
 ['average',/^average of (.+?) and (.+)$/i],['subtract',/^subtract (.+?) from (.+)$/i],
 ['percent',/^(.+?) (?:is )?what percentage of (.+)$/i],
 ];
 for(const [op,re] of patterns){
  const m=clean.match(re);
  if(m&&m[1].length<=55&&m[2].length<=55){
   const left=m[1].replace(/^the /i,'').trim(),right=m[2].replace(/^the /i,'').trim();
   if(left!==right)return {op,labels:[left,right]};
  }
 }
 return null;
}
function numericEvidence(rows,label,lines){
 const escape=s=>s.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&');
 const re=new RegExp('^'+escape(label)+'\\s*[:=]\\s*(INR|USD|EUR|GBP|₹|\\$|€|£)?\\s*(-?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?)\\s*(INR|USD|EUR|GBP|%|percent|days?|hours?|items?|units?)?\\s*\\.?$','i');
 const found=[];
 for(const row of rows)for(const line of lines(row.content)){
  const match=line.match(re);
  if(!match||match[1]&&match[3])continue;
  const raw=(match[1]||match[3]||'').toLowerCase();
  const unit=({'₹':'inr','$':'usd','€':'eur','£':'gbp',percent:'%'})[raw]||raw.replace(/s$/,'');
  const minor=moneyToMinor(match[2]);if(minor===null||Math.abs(minor)>1e12)continue;
  if(!found.some(f=>f.minor===minor&&f.unit===unit))found.push({row,line,minor,unit});
 }
 return found.length===1?found[0]:null;
}
const valueText=(minor,unit)=>{
 const val=(minor/100).toLocaleString('en-US',{maximumFractionDigits:3});
 return ['inr','usd','eur','gbp'].includes(unit)?unit.toUpperCase()+' '+val:unit==='%'?val+'%':unit?val+' '+unit:val;
};
export function checkAIAnswer(answer,citations){
 if(typeof answer!=='string'||!answer.trim()||!citations.length)return false;
 const ids=[...answer.matchAll(/\[(\d+)\]/g)].map(m=>Number(m[1]));
 return ids.length>0&&ids.every(id=>citations.some(c=>c.id===id));
}


export function answerFromDocument(question, fullRows, rankedRows=[], previous=''){
 const q=tidy(question), rows=fullRows.filter(r=>tidy(r.content)), qx=followupQuery(q,previous);
 const fallback={answer:'I couldn’t find enough evidence in this document to answer that. Try a name, heading, or exact phrase from the source.',citations:[]};
 const comparison=/\b(?:compare|versus|vs\.?|difference between)\b/i.test(q);
 const timelines=/\b(?:important dates|key dates|timeline|deadlines)\b/i.test(q);
 const calculations=/\b(?:calculate|compute|average|multiply|divide|percentage|sum of|add up|subtract|difference between|how many)\b/i.test(q);
 const summary=/^(?:(?:give|show|tell)\s+me\s+|please\s+)?(?:a\s+)?(?:summari[sz]e|summary|overview|main points|key points|what are (?:the )?key details|what is (?:this|the) (?:document|file) about)\b/i.test(q);
 const identity=nameRequest(q);
 const who=matchName(identity.parts,rows);
 const refs=[];
 function cite(row,quote){
  quote=tidy(quote).slice(0,285).trim();
  if(quote.length<4||!row.content.includes(quote))return null;
  const found=refs.find(c=>c.name===row.name&&c.page===row.page&&c.quote===quote);if(found)return found;
  const c={id:refs.length+1,name:row.name,page:row.page,quote};refs.push(c);return c;
 }
 function excerpts(body){return {answer:body+'\n\n'+refs.map(c=>'['+c.id+'] '+c.quote).join('\n\n'),citations:refs}}
 function lines(content){
  return content.match(/[^\n!?]+?(?:\.(?=\s|$)|[!?](?=\s|$)|\n|$)/g)?.map(s=>s.trim()).filter(Boolean)??[content];
 }
 function near(source,terms){
  if(source.length<=285)return source;
  const lower=source.toLowerCase();const offsets=terms.map(t=>lower.indexOf(t)).filter(i=>i>=0);const at=offsets.length?Math.min(...offsets):0;
  const left=Math.max(0,at-50), right=Math.min(source.length,left+280);
  return source.slice(left,right).trim();
 }
 if(!rows.length)return fallback;
 if(summary&&!comparison&&!calculations&&!/\b(?:about|of)\s+(?!(?:this|the)\s+(?:document|file)\b)\S+/i.test(q)){
  for(const row of selectSummaryChunks(rows,5)){
   for(const line of lines(row.content).slice(0,rows.length<=2?3:1)){cite(row,near(line,[]));if(refs.length===5)break;}
   if(refs.length===5)break;
  }
  if(refs.length)return excerpts(rows.length>5?'Here are key passages from a sample of this document:':'Here are key passages from this document:');
 }
 if(!comparison&&!calculations&&/\b(?:grand total|invoice total|amount due|total amount|total (?:of|for|on) (?:the |this )?invoice)\b/i.test(q)&&!/\b(?:excluding|before tax|subtotal|estimated|without|after discounts)\b/i.test(q)){
  const f=extractFinance(rows);
  if(f.total&&/\b(?:grand total|invoice total|amount due|total amount)\b/i.test(f.total.quote)){const r=rows.find(row=>row.page===f.total.page&&row.content.includes(f.total.quote));if(r&&cite(r,f.total.quote))return{answer:'The document lists '+f.total.quote+' [1].',citations:refs};}
 }
 const arithmetic=arithmeticRequest(q);
 if(arithmetic){
  const [left,right]=arithmetic.labels.map(label=>numericEvidence(rows,label,lines));
  if(left&&right&&left.unit===right.unit){
   const a=left.minor,b=right.minor, op=arithmetic.op;
   let result=null;
   if(op==='sum')result=a+b;
   if(op==='difference'||op==='compare')result=Math.abs(a-b);
   if(op==='average')result=(a+b)/2;
   if(op==='subtract')result=b-a;
   if(op==='percent'&&b!==0)result=Math.round(10000*a/b);
   if(result!==null&&Number.isFinite(result)){
    cite(left.row,left.line);cite(right.row,right.line);
    if(refs.length===2){
     const [l,r]=arithmetic.labels, A=valueText(a,left.unit),B=valueText(b,right.unit);
     const relation=op==='compare'?(a===b?'The values are equal. ':((a>b?l:r)+' is higher. ')):'';
     const label=({sum:'Sum',difference:'Absolute difference',compare:'Absolute difference',average:'Average',subtract:'Result',percent:'Percentage'})[op];
     const calculation=op==='percent'?A+' ÷ '+B+' × 100':op==='subtract'?B+' − '+A:op==='sum'?A+' + '+B:op==='average'?'('+A+' + '+B+') ÷ 2':'|'+A+' − '+B+'|';
     return {answer:l+': '+A+' [1]. '+r+': '+B+' [2]. '+relation+label+': '+calculation+' = '+valueText(result,op==='percent'?'%':left.unit)+'.',citations:refs};
    }
   }
  }
 }
 if(timelines&&!comparison&&!calculations){
  const hits=[];
  for(const row of rows)for(const line of lines(row.content))for(const m of line.matchAll(datePattern))hits.push({row,line,date:m[0],key:dateKey(m[0])});
  hits.sort((a,b)=>(a.key??Infinity)-(b.key??Infinity));
  for(const hit of hits){cite(hit.row,near(hit.line,[hit.date.toLowerCase()]));if(refs.length===5)break;}
  if(refs.length)return excerpts(hits.some(h=>h.key===null)?'Up to five date references, sorted where the date format is unambiguous. Ambiguous numeric dates are not interpreted:':'Up to five date references in chronological order:');
  return fallback;
 }
 const terms=lex(q).filter(t=>!((calculations||comparison)&&['calculate','compute','percentage','sum','multiply','divide','difference','compare','average','subtract','add','between'].includes(t))), context=lex(qx).filter(t=>!terms.includes(t)&&!['previous','question'].includes(t));
 let chosen=[];
 for(const row of rows){
  for(const s of lines(row.content)){
   const ws=termList(s);
   const direct=terms.filter(t=>has(ws,t)).length;
   const linked=context.filter(t=>has(ws,t)).length;
   const entity=who.length>0&&who.every(t=>nameWords(s).includes(t));
   if(who.length&&!entity)continue;
   if(!entity&&!direct)continue;
   if(!entity&&terms.length>=2&&direct<Math.ceil(terms.length/2))continue;
   const score=(entity?100:0)+4*direct+Math.min(2,linked)+Number(row.content===rankedRows[0]?.content);
   chosen.push({row,quote:near(s,entity?who:terms),score});
  }
 }
 chosen.sort((a,b)=>b.score-a.score);
 for(const p of chosen){cite(p.row,p.quote);if(refs.length===3)break}
 if(!refs.length)return fallback;
 if(who.length)return excerpts(identity.status?'The document mentions this name, but it does not say how the person is doing:':'This is how the person is mentioned in the document:');
 if(seemsUnresolved(q,terms,refs))return fallback;
 if(comparison||calculations||arithmetic)return excerpts('These source passages may help. Private mode didn’t compute or verify a comparison from them.');
 if(/^(?:please )?(?:why|explain|how does|how do|how did)\b/i.test(q))return excerpts('These passages are the document’s explanation. They may not establish a cause on their own:');
 return excerpts('Here are the most relevant passages from this document:');
}

function seemsUnresolved(q,terms,refs){
 if(!terms.length)return true;
 const words=termList(refs.map(r=>r.quote).join(' '));
 if(/\b(?:salary|pay|compensation|income|wage|age|birthday|birthdate|address|religion|nationality)\b/i.test(q)){
  const facts=terms.filter(t=>/^(?:salary|pay|compensation|income|wage|age|birthday|birthdate|address|religion|nationality)$/i.test(t));
  return facts.length>0&&!facts.some(t=>has(words,t));
 }
 return false;
}

export function candidateEvidence(question, rows, ranked, previous=''){
 const query=followupQuery(question,previous);
 const terms=[...new Set([...lex(query).filter(t=>!['previous','question'].includes(t)),...matchName(nameRequest(question).parts,rows)])];
 const lexical=rows.map(row=>({row,score:terms.filter(t=>has(termList(row.content),t)).length})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,3).map(x=>x.row);
 const summary=/\b(?:summary|summari[sz]e|key points|main points|document about|overview)\b/i.test(question);
 const sampled=summary?Array.from({length:Math.min(rows.length,5)},(_,i)=>rows[Math.floor(i*(rows.length-1)/Math.max(1,Math.min(rows.length,5)-1))]):[];
 const seen=new Set();
 return evidenceContext([...sampled,...lexical,...ranked].filter(r=>{const id=r.page+'|'+r.content;if(seen.has(id))return false;seen.add(id);return true}).slice(0,6));
}

