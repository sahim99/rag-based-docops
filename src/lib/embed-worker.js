import {pipeline,env} from '@huggingface/transformers';
env.allowLocalModels=false; env.useBrowserCache=true;
if(env.backends?.onnx?.wasm)env.backends.onnx.wasm.numThreads=1;
let pending;
self.onmessage=async ({data:{id,texts}})=>{
 try{
 pending??=pipeline('feature-extraction','Xenova/all-MiniLM-L6-v2',{dtype:'q8',device:'wasm',progress_callback:x=>{if(x.status==='progress')self.postMessage({id,progress:Math.round((x.progress||0)*.5)});}});
 let model;
 try{model=await pending}catch(e){pending=null;throw e}
 let vectors=[];for(let i=0;i<texts.length;i+=8){const out=await model(texts.slice(i,i+8),{pooling:'mean',normalize:true});vectors.push(...out.tolist());self.postMessage({id,progress:50+Math.round(Math.min(i+8,texts.length)/texts.length*50)});}
 self.postMessage({id,vectors});
 }catch(e){self.postMessage({id,error:'Could not generate semantic embeddings: '+e.message})}
}
