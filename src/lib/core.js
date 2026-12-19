export const MAX_PAGES=60, MAX_CHUNKS=80, CHUNK_SIZE=900, EMBEDDING_DIM=384;
export function chunkPages(pages){
 const result=[];
 for(let p=0;p<pages.length;p++){
 const content=String(pages[p]).replace(/\r\n?/g,'\n').replace(/[^\S\n]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
 let start=0;
 while(start<content.length){let end=Math.min(start+CHUNK_SIZE,content.length);
 if(end<content.length){let b=Math.max(content.lastIndexOf(' ',end),content.lastIndexOf('\n',end));if(b>start+CHUNK_SIZE/2)end=b}
 result.push({page:p+1,ordinal:result.length,content:content.slice(start,end).trim()});
 if(end===content.length)break;start=Math.max(start+1,end-100);
 }}
 if(result.length>MAX_CHUNKS)throw Error('Document exceeds 80 chunks. Split it into shorter files.');
 return result;
}
export function vectorString(v){
 if(!Array.isArray(v)||v.length!==EMBEDDING_DIM||v.some(n=>typeof n!=='number'||!Number.isFinite(n)||Math.abs(n)>1.01))throw Error('Invalid normalized embedding');
 const norm=Math.sqrt(v.reduce((s,n)=>s+n*n,0));
 if(norm<.95||norm>1.05)throw Error('Embedding is not normalized');
 return '['+v.map(n=>n.toFixed(7)).join(',')+']';
}
export function evidenceContext(rows,maxChars=6500){
 let total=0; const items=[];
 for(const r of rows){const text=String(r.content).slice(0,1100), name=String(r.name).slice(0,120);if(total+text.length>maxChars)break;
 items.push({id:items.length+1,page:r.page,name,text});total+=text.length;}
 return items;
}
export function validateCitations(v,items){
 const refs=Array.isArray(v)?v:[];const result=[];
 for(const c of refs){const e=items.find(x=>x.id===Number(c.id));const quote=typeof c.quote==='string'?c.quote.trim():'';if(!e||quote.length<8||quote.length>400||!e.text.includes(quote))continue;
 if(!result.some(x=>x.id===e.id&&x.quote===quote))result.push({id:e.id,page:e.page,name:e.name,quote});}
 return result.slice(0,6);
}
export function moneyToMinor(v){
 const s=String(v??'').replace(/[,₹$€£\s]/g,'');
 if(!/^-?\d+(\.\d{1,2})?$/.test(s))return null;
 const sign=s.startsWith('-')?-1:1,[x,y='']=s.replace('-','').split('.');
 const result=sign*(Number(x)*100+Number(y.padEnd(2,'0')));
 return Number.isSafeInteger(result)?result:null;
}
export function compareAmounts(a,b){
 const x=moneyToMinor(a),y=moneyToMinor(b);return x===null||y===null?null:(x-y)/100;
}
export function csv(rows){
 const clean=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 return rows.map(r=>r.map(clean).join(',')).join('\r\n');
}
export function selectSummaryChunks(chunks,n=7){
 if(chunks.length<=n)return chunks;
 return Array.from({length:n},(_,i)=>chunks[Math.round(i*(chunks.length-1)/(n-1))]);
}
export function splitSentences(text){
 return String(text).match(/[^.!?\n]+(?:[.!?](?=\s|$)|$)/g)?.map(s=>s.trim()).filter(s=>s.length>=12)??[];
}
export function quoteFor(text,query=''){
 const parts=splitSentences(text);
 const terms=query.toLowerCase().match(/[a-z0-9]{3,}/g)??[];
 const scores=s=>terms.reduce((n,t)=>n+(s.toLowerCase().includes(t)?1:0),0);
 const best=parts.sort((a,b)=>scores(b)-scores(a))[0]||String(text);
 return best.slice(0,280).trim();
}
export function privateSummary(rows){
 const selected=selectSummaryChunks(rows,5),seen=new Set();
 const points=[];
 for(const r of selected){const quote=quoteFor(r.content);if(quote&&!seen.has(quote)){seen.add(quote);points.push({page:r.page,quote,name:r.name||''});}}
 return {summary:points.slice(0,2).map(p=>p.quote).join(' '),points:points.slice(0,5),mode:'private-extractive',sampled:rows.length>5};
}
export function extractFinance(rows){
 let invoice=null,order=null,total=null,currency=null;
 for(const r of rows){
 const content=r.content;
 const src={name:r.name,page:r.page};
 for(const [field,re] of [['invoice',/\binvoice(?:\s+(?:no|number|id)\.?|\s*#)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9-]{2,})/i],['order',/\b(?:purchase\s+order|PO)(?:\s+(?:no|number|id)\.?|\s*#)?\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9-]{2,})/i],['total',/\b(?:grand\s+total|invoice\s+total|amount\s+due|total\s+amount|total)\s*[:=]?\s*(INR|USD|EUR|₹|\$|€)?\s*([\d,]+(?:\.\d{1,2})?)/i]]){
 const m=content.match(re);if(!m)continue;const evidence={...src,quote:m[0]};
 if(field==='invoice'&&!invoice)invoice={value:m[1],...evidence};
 if(field==='order'&&!order)order={value:m[1],...evidence};
 if(field==='total'){let n=moneyToMinor(m[2]);if(n!==null){const symbol=m[1]?.toUpperCase();const c=({'₹':'INR','$':'USD','€':'EUR'})[symbol]||symbol||null;if(!total||/grand|invoice total|amount due/i.test(m[0])){total={value:n/100,...evidence};currency=c}}}
 }}
 return {invoice,order,total,currency};
}
export function compareDocuments(groups){
 const docs=groups.map(g=>({name:g.name,...extractFinance(g.rows)}));
 const actions=[];
 for(const d of docs)if(!d.total)actions.push({title:'Review missing total',detail:'No supported labeled total found in '+d.name,citations:[]});
 for(let i=0;i<docs.length;i++)for(let j=i+1;j<docs.length;j++){
 const a=docs[i],b=docs[j];if(!a.total||!b.total)continue;
 if(!a.currency||!b.currency||a.currency!==b.currency){actions.push({title:'Verify currency',detail:'Cannot compare totals without matching explicit currencies.',citations:[a.total,b.total]});continue;}
 let diff=compareAmounts(a.total.value,b.total.value);actions.push({title:diff===0?'Totals match':'Review amount discrepancy',detail:a.name+' minus '+b.name+': '+a.currency+' '+diff.toFixed(2)+'. Verify the documents refer to the same transaction.',citations:[a.total,b.total]});
 }
 if(!actions.length)actions.push({title:'Review document fields',detail:'No comparable labeled total found. Inspect source excerpts before making decisions.',citations:[]});
 return {documents:docs,actions};
}
