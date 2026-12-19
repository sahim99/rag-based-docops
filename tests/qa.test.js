import test from 'node:test';
import assert from 'node:assert/strict';
import {chunkPages} from '../src/lib/core.js';
import {answerFromDocument,candidateEvidence,checkAIAnswer,followupQuery} from '../src/lib/qa.js';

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

test('chronology sorts named and ISO dates while refusing to guess numeric date order',()=>{
 const values=[{name,page:1,content:'Approved September 2025.\nLaunched 2024-08-19.\nReviewed 04/05/2025.\nAccepted 3 June 2025.'}];
 const a=answerFromDocument('Show the timeline',values);
 assert.deepEqual(a.citations.map(c=>c.quote),['Launched 2024-08-19.','Accepted 3 June 2025.','Approved September 2025.','Reviewed 04/05/2025.']);
 assert.match(a.answer,/Ambiguous numeric dates are not interpreted/);
});
test('comparison and simple arithmetic use exactly identified matching units',()=>{
 const v=[{name,page:1,content:'January revenue: USD 100.00\nFebruary revenue: USD 125.50\nMarch revenue: INR 500'}];
 for(const [query,out] of [
  ['Compare January revenue and February revenue',/February revenue is higher.*USD 25\.5/],
  ['What is the sum of January revenue and February revenue?',/USD 225\.5/],
  ['Average of January revenue and February revenue',/USD 112\.75/],
  ['What is the difference between January revenue and February revenue?',/USD 25\.5/],
  ['Subtract January revenue from February revenue',/USD 25\.5/],
  ['January revenue is what percentage of February revenue?',/79\.68%/],
 ]){
  const a=answerFromDocument(query,v);assert.match(a.answer,out,query);assert.equal(a.citations.length,2);
  assert.ok(a.citations.every(c=>v[0].content.includes(c.quote)));
 }
 const mixed=answerFromDocument('Compare January revenue and March revenue',v);
 assert.doesNotMatch(mixed.answer,/Absolute difference|is higher/);
});
test('arithmetic refuses ambiguous repeated operands and division by zero',()=>{
 const a=[{name,page:1,content:'Budget: USD 100\nForecast: USD 0\nBudget: USD 200'}];
 assert.doesNotMatch(answerFromDocument('What is the sum of Budget and Forecast?',a).answer,/Sum:/);
 const b=[{name,page:1,content:'Budget: USD 100\nForecast: USD 0'}];
 assert.doesNotMatch(answerFromDocument('Budget is what percentage of Forecast?',b).answer,/Percentage:/);
});
test('explicit explanations quote the stated rationale',()=>{
 const v=[{name,page:2,content:'The migration was delayed because a data validation check failed.'}];
 const a=answerFromDocument('Why was the migration delayed?',v);
 assert.match(a.answer,/validation check failed/);assert.equal(a.citations[0].page,2);
});
test('AI text requires a validated citation marker and rejects unknown markers',()=>{
 const verified=[{id:2}];
 assert.equal(checkAIAnswer('Observed claim [2].',verified),true);
 assert.equal(checkAIAnswer('No cited connection here.',verified),false);
 assert.equal(checkAIAnswer('First claim [2], unsupported second [7].',verified),false);
 assert.equal(checkAIAnswer('Authoritative-looking [2].',[]),false);
});

test('unique longer alphabetic first-page name matches a short name without reindexing legacy flattened pages',()=>{
 const v=[{name,page:1,content:'MD JORDANATHAN EXAMPLE Application Engineer Experience: Builds document applications. Portfolio: https://example.com/jordan99.'}];
 const identity=answerFromDocument('who is jordan',v,[]);
 assert.match(identity.answer,/JORDANATHAN EXAMPLE/);
 assert.ok(identity.citations.length&&v[0].content.includes(identity.citations[0].quote));
 assert.ok(candidateEvidence('who is jordan',v,[]).length);
 const status=answerFromDocument('how is jordan',v,[]);
 assert.match(status.answer,/does not say how the person is doing/);
 assert.match(status.answer,/JORDANATHAN EXAMPLE/);
});
test('ambiguous names, short prefixes, URLs, and body-only mentions are not treated as identity matches',()=>{
 const examples=[
  [[{name,page:1,content:'JORDANATHAN EXAMPLE\nJORDANSON EXAMPLE'}],'who is jordan'],
  [[{name,page:1,content:'JORDANATHAN EXAMPLE'}],'who is jor'],
  [[{name,page:1,content:'Visit https://example.com/jordanathan for questions.'}],'who is jordan'],
  [[{name,page:1,content:'No identity provided.'},{name,page:2,content:'Topic: Jordanathan framework.'}],'who is jordan'],
  [[{name,page:1,content:'JORDANATHAN EXAMPLE'}],'who is francis'],
 ];
 for(const [v,q] of examples)assert.equal(answerFromDocument(q,v).citations.length,0,q);
});
