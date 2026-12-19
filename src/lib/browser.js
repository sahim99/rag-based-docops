import {chunkPages,MAX_PAGES} from './core.js';
let worker, seq=0;
function embedWorker(){
 if(!worker)worker=new Worker(new URL('./embed-worker.js',import.meta.url),{type:'module'});
 return worker;
}
export async function embedTexts(texts,onProgress=()=>{}){
 const id=++seq,w=embedWorker();
 return new Promise((resolve,reject)=>{
 const timer=setTimeout(()=>{cleanup();reject(Error('Embedding model took too long. Retry after checking connection.'))},180000);
 const message=e=>{if(e.data.id!==id)return;if(e.data.progress!==undefined)onProgress(e.data.progress);else{cleanup();if(e.data.error)reject(Error(e.data.error));else resolve(e.data.vectors);}};
 const error=()=>{cleanup();worker?.terminate();worker=null;reject(Error('Embedding worker unavailable. Refresh and retry.'));};
 function cleanup(){clearTimeout(timer);w.removeEventListener('message',message);w.removeEventListener('error',error)}
 w.addEventListener('message',message);w.addEventListener('error',error);w.postMessage({id,texts});
 });
}
export async function readFile(file){
 if(file.size>4*1024*1024)throw Error('Choose a PDF or TXT under 4 MB.');
 const raw=await file.arrayBuffer();let pages;
 if(file.name.toLowerCase().endsWith('.pdf')){
  const pdf=await import('pdfjs-dist');pdf.GlobalWorkerOptions.workerSrc='/pdf.worker.min.mjs';
  const d=await pdf.getDocument({data:new Uint8Array(raw)}).promise;
  try{if(d.numPages>MAX_PAGES)throw Error('PDF cannot exceed '+MAX_PAGES+' pages.');
   pages=[];for(let p=1;p<=d.numPages;p++){let pg=await d.getPage(p),tc=await pg.getTextContent();pages.push(tc.items.map(x=>('str' in x?x.str+(x.hasEOL?'\n':' '):'')).join(''));}
  }finally{await d.destroy()}
 }else if(file.name.toLowerCase().endsWith('.txt'))pages=[new TextDecoder().decode(raw)];else throw Error('Only PDF and TXT are supported.');
 const chunks=chunkPages(pages);
 if(!chunks.length)throw Error('No selectable text found. Scanned PDFs need OCR, not included in v1.');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw))).map(x=>x.toString(16).padStart(2,'0')).join('');
 return {name:file.name,pageCount:pages.length,sha256:digest,chunks};
}
