import {evidenceContext, extractFinance, selectSummaryChunks} from './core.js';

const common=new Set('about after also and are can could details does explain find from give has have how information into list many me of on or please provide says show is am be been being much any tell than that the their them then there these they this those to was were what when where which who why will with would you your document file'.split(' '));
const termList=s=>String(s).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
const lex=s=>[...new Set(termList(s).filter(w=>w.length>=2&&!common.has(w)))];
const key=w=>w.length>4?w.replace(/(?:ies|s)$/u,m=>m==='ies'?'y':''):w;
const equivalent=(a,b)=>a===b||key(a)===key(b);
const has=(words,term)=>words.some(w=>equivalent(w,term));
const tidy=s=>String(s??'').trim();

export function followupQuery(question, previous=''){
 const q=tidy(question), p=tidy(previous).slice(0,300);
 if(!p||!/\b(?:he|she|his|her|they|their|it|its|those|that)\b/i.test(q))return q;
 if(/^\s*(?:who|what)\s+(?:is|are)\s+\S+\s*\??\s*$/i.test(q)&&!/\b(?:he|she|they|it|that)\b/i.test(q))return q;
 return q+'\nPrevious question: '+p;
}

export function answerFromDocument(question, fullRows, rankedRows=[], previous=''){
 const q=tidy(question), rows=fullRows.filter(r=>tidy(r.content)), qx=followupQuery(q,previous);
 const fallback={answer:'I couldn’t find enough evidence in this document to answer that. Try a name, heading, or exact phrase from the source.',citations:[]};
 const comparison=/\b(?:compare|versus|vs\.?|difference between)\b/i.test(q);
 const timelines=/\b(?:important dates|key dates|timeline|deadlines)\b/i.test(q);
 const calculations=/\b(?:calculate|compute|average|multiply|divide|percentage|sum of|add up|subtract|difference between|how many)\b/i.test(q);
 const summary=/^(?:(?:give|show|tell)\s+me\s+|please\s+)?(?:a\s+)?(?:summari[sz]e|summary|overview|main points|key points|what are (?:the )?key details|what is (?:this|the) (?:document|file) about)\b/i.test(q);
 const subject=q.match(/^(?:please\s+)?(?:who\s+(?:is|was|are)\s+|tell me about\s+)([\p{L}][\p{L}\p{M}.'’-]*(?:\s+[\p{L}][\p{L}\p{M}.'’-]*){0,4})\s*[?.!]*$/iu);
 const who=subject?lex(subject[1]):[];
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
 if(timelines&&!comparison&&!calculations){
  const datePattern=/\b(?:\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}-\d{2}-\d{2}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:\d{1,2},?\s+)?\d{4})\b/i;
  for(const row of rows){for(const s of lines(row.content)){const match=s.match(datePattern);if(match)cite(row,near(s,[match[0].toLowerCase()]));if(refs.length===5)break;}if(refs.length===5)break;}
  if(refs.length)return excerpts('Here are date references in the document:');
  return fallback;
 }
 const terms=lex(q).filter(t=>!((calculations||comparison)&&['calculate','compute','percentage','sum','multiply','divide','difference','compare','average','subtract','add','between'].includes(t))), context=lex(qx).filter(t=>!terms.includes(t)&&!['previous','question'].includes(t));
 let chosen=[];
 for(const row of rows){
  for(const s of lines(row.content)){
   const ws=termList(s);
   const direct=terms.filter(t=>has(ws,t)).length;
   const linked=context.filter(t=>has(ws,t)).length;
   const entity=who.length>0&&who.every(t=>has(ws,t));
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
 if(who.length)return excerpts('This is how the person is mentioned in the document:');
 if(seemsUnresolved(q,terms,refs))return fallback;
 if(comparison||calculations)return excerpts('These source passages may help. Private mode didn’t compute or verify a comparison from them.');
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
 const terms=lex(query).filter(t=>!['previous','question'].includes(t));
 const lexical=rows.map(row=>({row,score:terms.filter(t=>has(termList(row.content),t)).length})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,3).map(x=>x.row);
 const summary=/\b(?:summary|summari[sz]e|key points|main points|document about|overview)\b/i.test(question);
 const sampled=summary?Array.from({length:Math.min(rows.length,5)},(_,i)=>rows[Math.floor(i*(rows.length-1)/Math.max(1,Math.min(rows.length,5)-1))]):[];
 const seen=new Set();
 return evidenceContext([...sampled,...lexical,...ranked].filter(r=>{const id=r.page+'|'+r.content;if(seen.has(id))return false;seen.add(id);return true}).slice(0,6));
}

