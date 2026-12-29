import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import handler from "../api/strategy/learn.js";
const originalFetch=globalThis.fetch, originalKey=process.env.AI_GATEWAY_API_KEY, originalModel=process.env.MARKETVIEW_AI_MODEL;
afterEach(()=>{globalThis.fetch=originalFetch;if(originalKey===undefined)delete process.env.AI_GATEWAY_API_KEY;else process.env.AI_GATEWAY_API_KEY=originalKey;if(originalModel===undefined)delete process.env.MARKETVIEW_AI_MODEL;else process.env.MARKETVIEW_AI_MODEL=originalModel;});
function harness(){return{statusCode:200,headers:{},body:null,setHeader(k,v){this.headers[k.toLowerCase()]=v;},status(n){this.statusCode=n;return this;},json(x){this.body=x;return this;}};}
async function invoke(req){const res=harness();await handler(req,res);return res;}
test("strategy learning rejects non-POST requests",async()=>{const r=await invoke({method:"GET"});assert.equal(r.statusCode,405);assert.equal(r.headers.allow,"POST");});
test("strategy learning requires supplied transcript text",async()=>{const r=await invoke({method:"POST",body:{transcript:"short"}});assert.equal(r.statusCode,400);assert.match(r.body.error,/transkription/i);});
test("strategy learning rejects oversized source text",async()=>{const r=await invoke({method:"POST",body:{transcript:"x".repeat(24001)}});assert.equal(r.statusCode,413);});
test("strategy learning extracts hypotheses but marks them as unapproved",async()=>{process.env.AI_GATEWAY_API_KEY="test";process.env.MARKETVIEW_AI_MODEL="test-model";globalThis.fetch=async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({summary:"Test",concepts:["trend"],hypotheses:[{name:"Pullback"}],warnings:[],testPlan:["walk-forward"]})}}]}),{status:200,headers:{"content-type":"application/json"}});const r=await invoke({method:"POST",body:{transcript:"A".repeat(100),url:"https://instagram.com/reel/example",title:"Test"}});assert.equal(r.statusCode,200);assert.equal(r.body.status,"hypotheses_only");assert.equal(r.body.analysis.hypotheses[0].name,"Pullback");assert.equal(r.headers["cache-control"],"no-store, max-age=0");});
