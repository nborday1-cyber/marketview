import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBrainAgent, resolveBrainVerdict } from '../api/smart-money.js';

test('brain agent output is normalized and unknown statuses fail closed',()=>{
 const result=normalizeBrainAgent({status:'VERIFIED_BY_AI',summary:'Test',evidence:['e'],concerns:[]},'risk');
 assert.equal(result.status,'LIMITED');assert.equal(result.id,'risk');
});
test('brain council fails closed when strategy validation or data quality is missing',()=>{
 const result=resolveBrainVerdict({technical:{direction:'LONG'},dataQuality:{ok:true},strategyGate:{approved:false},riskChecks:{basicVolatilityOk:true,killSwitchActive:false}},[{id:'risk',status:'PASS'},{id:'validator',status:'PASS'}],{verdict:'LONG'});
 assert.equal(result.verdict,'WAIT');assert.equal(result.executionEligible,false);assert.ok(result.blockers.length>0);
});
test('brain council only returns a directional analysis when all deterministic gates pass',()=>{
 const snapshot={technical:{direction:'LONG'},dataQuality:{ok:true},strategyGate:{approved:true,validation:{n:20,expectancy:.2,pf:1.3,dd:10},test:{n:30,expectancy:.1,pf:1.2,dd:12}},riskChecks:{basicVolatilityOk:true,killSwitchActive:false}};
 const result=resolveBrainVerdict(snapshot,[{id:'risk',status:'PASS'},{id:'validator',status:'PASS'}],{verdict:'LONG'});
 assert.equal(result.verdict,'LONG');assert.equal(result.executionEligible,false);
});
