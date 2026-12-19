import { test } from "node:test";
import assert from "node:assert/strict";
import { DevnetSimulator } from "../src/devnet-simulator.ts";
const tx:any={id:"t1",agentDescription:"pay",instructions:[{programId:"11111111111111111111111111111111",accounts:["A","B"]}],serializedTransaction:"AA==",accountKeys:["A","B"]};
function fakeFetch(pre:number[],post:number[],err:any=null){return async(_u:string,init:any)=>{const body=JSON.parse(init.body);const result=body.method==="getMultipleAccounts"?{value:pre.map(l=>({lamports:l}))}:{value:{err,accounts:post.map(l=>({lamports:l}))}};return{json:async()=>({result})};};}
test("devnet adapter diffs balances into movements, labelled",async()=>{const s=new DevnetSimulator("https://api.devnet.solana.com",fakeFetch([1000,0],[600,400]) as any);const r=await s.simulate(tx);assert.equal(r.source,"devnet-rpc-simulation");assert.deepEqual(r.movements,[{from:"A",to:"B",amount:400}]);assert.equal(r.incomplete,false);});
test("devnet adapter fails closed without serialized tx",async()=>{const s=new DevnetSimulator();const r=await s.simulate({id:"x",agentDescription:"",instructions:[]});assert.equal(r.incomplete,true);assert.ok(r.error);});
test("devnet adapter fails closed on simulation error",async()=>{const s=new DevnetSimulator("x",fakeFetch([1,0],[1,0],{InstructionError:[0,"Custom"]}) as any);const r=await s.simulate(tx);assert.equal(r.incomplete,true);});
test("unpaired decrease is unaccounted, incomplete",async()=>{const s=new DevnetSimulator("x",fakeFetch([1000,0],[500,400]) as any);const r=await s.simulate(tx);assert.equal(r.incomplete,true);assert.ok(r.movements.some(m=>m.to==="unaccounted"));});
