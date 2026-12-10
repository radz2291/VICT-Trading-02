import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
const {default:puppeteer}=await import(process.env.PUPPETEER_MODULE?pathToFileURL(process.env.PUPPETEER_MODULE).href:'puppeteer-core');
const url=process.argv[2] || 'http://127.0.0.1:4279';
const out=resolve(process.argv[3] || '.');
await mkdir(out,{recursive:true});
const browser=await puppeteer.launch({headless:true,executablePath:process.env.CHROME_BIN});
const page=await browser.newPage();
const errors=[],steps=[];
page.on('pageerror',e=>errors.push(e.message));
const text=()=>page.evaluate(()=>document.body.innerText);
const click=async label=>{
  const button=await page.waitForFunction(label=>[...document.querySelectorAll('button')].find(b=>b.getBoundingClientRect().width && b.innerText.trim()===label),{timeout:6500},label);
  await button.click(); await button.dispose();
};
const wait=async predicate=>page.waitForFunction(predicate,{timeout:8000});
const status=async(condition,step)=>{await wait(condition);steps.push(step)};
const option=async(trigger,label)=>{
  await click(trigger);
  await page.locator('::-p-aria('+label+'[role="option"])').setTimeout(5000).click();
};
const field=async (name,value)=>{
  const e=await page.$('[name="'+name+'"]');
  assert(e,'Field '+name+' is missing');
  await e.evaluate((node,value)=>{node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}));},value);
};
try{
  await page.setViewport({width:1440,height:900});
  await page.goto(url);
  await status(()=>document.querySelector('canvas') && document.querySelector('.market-price')?.innerText!=='—','First chart');
  await page.screenshot({path:join(out,'chart-desktop.png')});
  await option('XAUUSD','EURUSD');
  await status(()=>document.querySelector('.market-name').innerText.includes('Euro'),'Switch instrument');
  await click('1h');
  await status(()=>document.querySelector('.market-name').innerText.includes('1h'),'Switch timeframe');
  await click('Add level'); await click('Drawings');
  await status(()=>document.querySelector('[name=Price]'),'Add level');
  await field('Note','Desk level');await click('Save level');
  await status(()=>Object.values(localStorage).some(v=>v.includes('Desk level')),'Save drawing note');
  await page.reload();await click('Drawings');
  await status(()=>document.querySelector('.market-name').innerText.includes('Euro') && Object.values(localStorage).some(v=>v.includes('Desk level')),'Restore market and drawing');
  await click('Close panel');
  await click('Replay');await click('Start replay');
  await status(()=>document.querySelector('.chart-footer')?.innerText.includes('Blind replay'),'Start replay');
  const before=await page.$eval('.chart-footer time',n=>n.innerText);
  await click('Step');
  await page.waitForFunction(before=>document.querySelector('.chart-footer time').innerText!==before,{},before);
  steps.push('Step clock');
  await click('Return to current');await click('Close panel');
  await click('Scripts');await option('Add indicator','SMA');
  await status(()=>document.querySelector('[name=Source]')?.value?.length>0,'Open indicator');
  await field('Name','Desk SMA');await click('Save script');
  await status(()=>Object.values(localStorage).some(v=>v.includes('Desk SMA')),'Save script draft');
  await click('Run backtest');
  await status(()=>document.querySelector('.result-summary')?.innerText.includes('completed'),'Run deterministic SMA');
  await page.screenshot({path:join(out,'scripts-desktop.png')});
  for(const width of [768,375]){
    await page.setViewport({width,height:812});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Horizontal overflow '+width);
    await click('Close panel');await click('Scripts');
    await wait(()=>!!document.querySelector('[name=Source]'));
    await page.screenshot({path:join(out,'scripts-'+width+'.png')});
    steps.push('Scripts and chart at '+width+' px');
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'smoke.json'),JSON.stringify({browser:await browser.version(),steps,errors},null,2)+'\n');
  console.log(JSON.stringify({steps,errors}));
}catch(error){console.error(JSON.stringify({steps,errors,body:await text()},null,2));throw error}
finally{await browser.close()}
