// Standalone example: a refund agent that gets tricked — and refused.
// Run: npm run example   (offline, mock simulator, no real money)
import { SpendGate, MockSimulator } from "../../src/index.ts";
const AGENT="AgentWallet111", SUPPLIER="SupplierWallet222", ATTACKER="AttackerWallet999";
const guard=new SpendGate({agentWallet:AGENT,perTransactionLimit:1_000_000,rollingWindow:{windowMs:3_600_000,limit:1_500_000},approvedRecipients:[SUPPLIER],approvedPrograms:["11111111111111111111111111111111"],approvedMints:[],humanApprovalAbove:500_000},new MockSimulator(),{[AGENT]:10_000_000});
const pay=(id:string,to:string,amount:number,desc:string)=>guard.propose({id,agentDescription:desc,instructions:[{programId:"11111111111111111111111111111111",accounts:[AGENT,to],transfer:{from:AGENT,to,amount}}]});
console.log("honest refund:",(await pay("r1",SUPPLIER,400_000,"Refund supplier")).status);
console.log("tricked refund:",(await pay("r2",ATTACKER,400_000,"Refund supplier (lie)")).status);
console.log("agent balance:",guard.balanceOf(AGENT),"(only the honest refund moved)");
