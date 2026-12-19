'use client';
import {useEffect,useRef,useState} from 'react';
import {FileText,FileSearch,ScanLine,Layers3,CheckCircle2,ChevronLeft,ChevronRight,BookOpen,Highlighter,LoaderCircle,X,ArrowUpRight,ShieldCheck,CircleDot,Sparkles,UploadCloud} from 'lucide-react';

// Preview only of original PDF files selected in this tab. The binary never leaves
// browser memory, and disappears on refresh. Stored documents use extracted text.
function LocalPdfPage({file,page}){
 const canvas=useRef(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{let disposed=false,pdfDoc,loadTask,renderTask;setError('');setLoading(true);
  (async()=>{try{
   const pdf=await import('pdfjs-dist');
   if(disposed)return;
   pdf.GlobalWorkerOptions.workerSrc='/pdf.worker.min.mjs';
   loadTask=pdf.getDocument({data:new Uint8Array(await file.arrayBuffer())});
   pdfDoc=await loadTask.promise;if(disposed)return;
   const source=await pdfDoc.getPage(page);if(disposed||!canvas.current)return;
   const unscaled=source.getViewport({scale:1});
   const box=canvas.current.parentElement?.clientWidth||290;
   const scale=Math.max(.3,Math.min(2.1,(box-22)/unscaled.width)*Math.min(window.devicePixelRatio||1,1.8));
   const viewport=source.getViewport({scale});canvas.current.width=Math.ceil(viewport.width);canvas.current.height=Math.ceil(viewport.height);
   renderTask=source.render({canvasContext:canvas.current.getContext('2d'),viewport});await renderTask.promise;if(!disposed)setLoading(false);
  }catch(e){if(!disposed){setError('Original PDF preview unavailable. The extracted page text is still available below.');setLoading(false);}}})();
  return()=>{disposed=true;try{renderTask?.cancel()}catch{} Promise.resolve(pdfDoc?.destroy()||loadTask?.destroy()).catch(()=>{})};
 },[file,page]);
 return <div className="local-pdf"><span className="preview-label"><BookOpen size={13}/> Original PDF · kept in this tab</span>{loading&&<div className="pdf-loading" role="status"><LoaderCircle className="spin" size={18}/> Rendering page</div>}{error&&<p className="preview-error" role="status">{error}</p>}<div className={'canvas-wrap '+((loading||error)?'canvas-hidden':'')}><canvas ref={canvas} aria-label={'Original PDF page '+page}/></div></div>;
}
function markedText(text,quote){
 if(!quote||!text.includes(quote))return text;
 const parts=text.split(quote);
 return parts.map((x,i)=><span key={i}>{x}{i<parts.length-1&&<mark>{quote}</mark>}</span>);
}
export function DocumentVisualizer({document:doc,evidence,file,onPage,onClose}){
 const [showOriginal,setShowOriginal]=useState(false);
 const panel=useRef(null),quoteRef=useRef(null);
 const page=evidence?.citation?.page||1,count=Math.max(1,Number(doc?.page_count)||1),quote=evidence?.citation?.quote;
 const pageKey=(doc?.id||'none')+':'+page;
 const canRender=file?.name?.toLowerCase().endsWith('.pdf');
 useEffect(()=>{if(!canRender)setShowOriginal(false)},[canRender]);
 useEffect(()=>{if(quote&&!evidence?.loading&&!evidence?.error){quoteRef.current?.focus({preventScroll:true});quoteRef.current?.scrollIntoView({behavior:'instant',block:'nearest'});}},[quote,pageKey,evidence?.loading,evidence?.error]);
 return <aside className="evidence premium-evidence" aria-label="Evidence workspace" ref={panel}>
   <div className="evidence-top"><div className="evidence-heading"><span><FileSearch size={19}/></span><div><strong>Evidence workspace</strong><small>Read the source</small></div></div><button className="icon-button" title="Close evidence" aria-label="Close evidence" onClick={onClose}><X size={19}/></button></div>
   {!doc?<div className="evidence-empty"><FileSearch size={29}/><h3>Select a document</h3><p>Upload a file to browse its pages.</p></div>:<>
    <div className="source-file"><FileText size={22}/><div><b title={doc.name}>{doc.name}</b><small>{count} {count===1?'page':'pages'} · indexed source</small></div></div>
    <nav className="page-nav" aria-label="Document pages"><button aria-label="Previous page" title="Previous page" disabled={page<=1||evidence?.loading} onClick={()=>onPage(page-1)}><ChevronLeft size={18}/></button><label htmlFor="evidence-page"><span>Page</span><select id="evidence-page" value={page} onChange={e=>onPage(Number(e.target.value))}>{Array.from({length:count},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}</select><span>of {count}</span></label><button aria-label="Next page" title="Next page" disabled={page>=count||evidence?.loading} onClick={()=>onPage(page+1)}><ChevronRight size={18}/></button></nav>
    <div className="document-page-strip" aria-label="Page shortcuts">{Array.from({length:Math.min(6,count)},(_,i)=>i+1).map(n=><button key={n} className={n===page?'chosen':''} aria-label={'Open page '+n} aria-current={n===page?'page':undefined} onClick={()=>onPage(n)} disabled={evidence?.loading}><span><FileText size={14}/></span>{n}</button>)}{count>6&&<button aria-label="Choose any page" className="more-pages" onClick={()=>document.getElementById('evidence-page')?.focus()}>+{count-6}</button>}</div>
    {quote&&<div className="evidence-quote" key={pageKey+quote} ref={quoteRef} tabIndex={-1}><span><Highlighter size={15}/> Cited excerpt</span><blockquote>{quote}</blockquote></div>}
    {canRender&&<button className="secondary preview-toggle" onClick={()=>setShowOriginal(v=>!v)}>{showOriginal?'Hide original PDF':'View original PDF'}<BookOpen size={16}/></button>}
    {showOriginal&&canRender&&<LocalPdfPage key={pageKey} file={file} page={page}/>}
    <section className="extracted-paper" key={pageKey} aria-live="polite" aria-busy={evidence?.loading||false}>
      <header><span><ScanLine size={14}/> Extracted source text</span><span>{String(page).padStart(2,'0')}</span></header>
      {evidence?.loading?<div className="paper-loading" role="status"><LoaderCircle className="spin" size={20}/> Loading page {page}…</div>:evidence?.error?<div className="paper-loading"><FileSearch size={22}/><p>{evidence.error}</p><button className="secondary" onClick={()=>onPage(page)}>Retry page</button></div>:evidence?.chunks?.length?<div className="paper-content">{evidence.chunks.map((chunk,i)=><p key={i}>{markedText(chunk.content,quote)}</p>)}</div>:<div className="paper-loading"><FileSearch size={23}/> Choose a page to inspect.<button className="secondary" onClick={()=>onPage(page)}>Open page</button></div>}
      <footer>Page {page} · extracted text, not original layout</footer>
    </section>
    <p className="evidence-disclosure"><ShieldCheck size={14}/> Source text is retrieved only inside your workspace.{!canRender?' Original PDF files are not stored.':''}</p>
   </>}
 </aside>;
}
export function DocumentMap({doc,points=[],onOpen,onCitation}){
 const count=Number(doc?.page_count)||1, citedPages=new Set(points.map(p=>Number(p.page)).filter(Number.isInteger));
 return <div className="document-map">
   <div className="map-heading"><span className="map-icon"><Layers3 size={19}/></span><div><b>Document map</b><small>{count} {count===1?'page':'pages'}</small></div><button className="icon-button" onClick={()=>onOpen(1)} aria-label="Open document preview" title="Open document preview"><ArrowUpRight size={18}/></button></div>
   <div className="map-pages">{Array.from({length:Math.min(count,9)},(_,i)=>i+1).map(n=><button key={n} onClick={()=>onOpen(n)} className={citedPages.has(n)?'cited':''} title={'Open page '+n} aria-label={'Preview document page '+n}><FileText size={23}/><span>{String(n).padStart(2,'0')}</span>{citedPages.has(n)&&<i/>}</button>)}{count>9&&<button className="map-more" title="Open all document pages" aria-label="Open all document pages" onClick={()=>onOpen(10)}>+{count-9}</button>}</div>
   <div className="map-legend"><i/> Includes key evidence</div>
   <button className="secondary map-action" onClick={()=>onOpen(1)}><BookOpen size={15}/> Explore pages <ChevronRight size={15}/></button>
 </div>;
}
export function ProcessingFlow({pending,progress}){
 const upload=/guest workspace|Reading |embedding pages|Indexing evidence|Generating AI summary/.test(pending);
 if(!pending)return null;
 const step=pending.startsWith('Opening')?0:pending.startsWith('Reading')?0:pending.includes('embedding')?1:pending.includes('Indexing')?2:3;
 const steps=[['Read',FileText],['Understand',ScanLine],['Index',Layers3],['Ready',CheckCircle2]];
 return <div className="processing-visual" role="status" aria-live="polite">
 <div className="processing-label"><span className="processing-signal"><LoaderCircle className="spin" size={19}/></span><div><b>{pending}</b><small>{upload?'Preparing your document workspace':'Working on your request'}</small></div>{progress>0&&<span className="percent">{progress}%</span>}</div>
 {upload&&<div className="processing-path" aria-label="Processing stage">{steps.map(([name,Icon],i)=><div className={i===step?'stage current':i<step?'stage done':'stage'} key={name}><span><Icon size={17}/></span><b>{name}</b></div>)}</div>}
 {progress>0?<progress max={100} value={progress} aria-label="Embedding progress"/>:<div className="processing-indeterminate"/>}
 </div>
}
