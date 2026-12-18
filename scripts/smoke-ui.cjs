/** UI-only fixture test: real Next.js UI with synthetic API response fixtures. Not DB/model integration. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const url=process.env.DOCOPS_BASE_URL||'http://127.0.0.1:3174';
const doc={id:'11111111-1111-4111-8111-111111111111',name:'Invoice-2041.txt',page_count:1,created_at:'2026-12-17T00:00:00Z',summary:{summary:'Synthetic invoice for Northstar Paperworks. Payment is due within 30 days of receipt. Grand total: INR 48500.',mode:'private-extractive',points:[{page:1,name:'Invoice-2041.txt',quote:'Payment is due within 30 days of receipt.'},{page:1,name:'Invoice-2041.txt',quote:'Grand total: INR 48500.'},{page:1,name:'Invoice-2041.txt',quote:'The procurement team must verify the purchase order and approve the invoice before payment.'}]}};
const doc2={...doc,id:'22222222-2222-4222-8222-222222222222',name:'Purchase-order-7201.txt'};
const answer={role:'assistant',content:'The invoice has a 30-day payment window. [1]',citations:[doc.summary.points[0]]};
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await b.newPage({viewport:{width:1440,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url,{waitUntil:'networkidle'});await page.getByRole('heading',{name:'Welcome back'}).waitFor({timeout:20000});await page.screenshot({path:'screenshots/sign-in.png'});
 const actual=await page.request.get(url+'/api/health');assert.equal(actual.status(),200);assert.equal((await actual.json()).status,'ok');
 // Intercept API responses only after testing the actual login page & health route.
 await page.route('**/api/**',async route=>{
   const u=new URL(route.request().url()), p=u.pathname;
   let data={};
   if(p.endsWith('/health'))data={status:'ok',databaseConfigured:true,cloudConfigured:true};
   else if(p.endsWith('/auth/me'))data={user:{username:'sample-reviewer'}};
   else if(p.endsWith('/documents'))data={documents:[doc,doc2]};
   else if(p.endsWith('/messages'))data={messages:[{role:'user',content:'What is the payment window?'},answer]};
   else if(p.endsWith('/evidence'))data={chunks:[{name:doc.name,page:1,content:'Invoice number: INV-2041. Payment is due within 30 days of receipt. Grand total: INR 48500.'}]};
   else if(p.endsWith('/workflow'))data={steps:['Extract labeled fields','Compare explicit totals','Verify exact source evidence','Prepare review checklist'],actions:[{title:'Review amount discrepancy',detail:'Invoice minus PO: INR 8500.00.',citations:[doc.summary.points[1]]}]};
   await route.fulfill({status:200,json:data})
 });
 await page.reload({waitUntil:'networkidle'});await page.getByRole('heading',{name:'Document summary'}).waitFor();
 await page.getByText('Synthetic invoice for Northstar Paperworks.',{exact:false}).first().waitFor();
 await page.screenshot({path:'screenshots/overview-light-fixture.png'});
 await page.getByRole('button',{name:'Chat',exact:true}).click();await page.getByText('The invoice has a 30-day payment window.',{exact:false}).waitFor();
 await page.getByRole('button',{name:/Invoice-2041.txt · p. 1/}).click();
 await page.getByRole('heading',{name:'Evidence workspace'}).waitFor();await page.locator('mark').waitFor();assert.equal(await page.locator('mark').textContent(),'Payment is due within 30 days of receipt.');
 await page.getByRole('button',{name:'Dark mode'}).click();
 await page.screenshot({path:'screenshots/chat-dark-fixture.png'});
 await page.getByRole('button',{name:'Close evidence'}).click();
 await page.getByRole('button',{name:'Agent workflows'}).click();
 await page.getByLabel('Invoice-2041.txt',{exact:true}).check();await page.getByLabel('Purchase-order-7201.txt',{exact:true}).check();
 await page.getByRole('button',{name:'Run reconciliation'}).click();await page.getByText('Review amount discrepancy',{exact:true}).waitFor();
 await page.getByLabel('Approve Review amount discrepancy').check();assert.ok(await page.getByText('1/1 reviewed').isVisible());
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export CSV report'}).click();assert.equal((await download).suggestedFilename(),'docops-reconciliation.csv');
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Open navigation'}).click();await page.getByRole('button',{name:'Overview',exact:true}).click();
 await page.getByRole('heading',{name:'Document summary'}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.screenshot({path:'screenshots/mobile-dark-fixture.png'});
 assert.deepEqual(errors,[]);
 console.log('PASS: real rendered sign-in & health route; synthetic UI fixtures overview/chat, evidence highlight, theme, workflow checklist/CSV, responsive no overflow; no page errors. No live DB/LLM exercised.');
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
