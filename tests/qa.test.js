import test from 'node:test';
import assert from 'node:assert/strict';
import {chunkPages} from '../src/lib/core.js';
import {answerFromDocument,candidateEvidence,followupQuery} from '../src/lib/qa.js';

const name='synthetic-profile.txt';
const rows=chunkPages(['SAHIM SAMPLE — Application Engineer\nExperience: Builds document search applications and APIs.\nSkills: JavaScript, PostgreSQL and Python.\nJoined September 2025.']).map(r=>({...r,name}));
test('identity matches a short exact first name even with no semantic candidates and returns verbatim page citations',()=>{
 const result=answerFromDocument('who is sahim',rows,[]);
 assert.match(result.answer,/SAHIM SAMPLE — Application Engineer/);
 assert.equal(result.citations[0].page,1);
 assert.ok(rows[0].content.includes(result.citations[0].quote));
});
test('a named person absent from the selected document does not borrow related passages or other documents',()=>{
 const result=answerFromDocument('who is samantha',rows,[{name:'other.txt',page:1,content:'Samantha Example'}]);
 assert.equal(result.citations.length,0);
});
test('supported fact, dates, and summaries return cited content',()=>{
 for(const [query,expected] of [['What are the skills?',/PostgreSQL/],['Show important dates',/September 2025/],['Summarize this document',/SAHIM SAMPLE/]]){
  const r=answerFromDocument(query,rows);assert.match(r.answer,expected);assert.ok(r.citations.length);
 }
});
test('unsupported salary is not confused with a person match',()=>{
 const r=answerFromDocument('What is Sahim’s salary?',rows);
 assert.equal(r.citations.length,0);assert.match(r.answer,/couldn’t find/);
});
test('follow-up uses previous user question only for references and only cites document text',()=>{
 assert.match(followupQuery('What are his skills?','Who is Sahim?'),/Previous question: Who is Sahim/);
 assert.doesNotMatch(followupQuery('What are the skills?','Who is Sahim?'),/Previous question/);
 assert.match(answerFromDocument('What are his skills?',rows,[],'Who is Sahim?').answer,/Python/);
 assert.equal(candidateEvidence('Who is Sahim?',rows,[]).length,1);
});
test('private mode identifies explicit total, and does not invent comparison arithmetic',()=>{
 const finance=[{name:'synthetic-invoice.txt',page:1,content:'Tax: INR 150. Grand total: INR 2,500. Deposit: INR 500.'}];
 assert.match(answerFromDocument('What is the invoice total?',finance).answer,/2,500/);
 assert.match(answerFromDocument('Calculate the percentage of the deposit',finance).answer,/didn’t compute/);
});
test('extraction preserves newlines and line-bound citations',()=>{
 assert.match(rows[0].content,/Engineer\nExperience/);
 assert.equal(answerFromDocument('who is sahim',rows).citations[0].quote,'SAHIM SAMPLE — Application Engineer');
});
