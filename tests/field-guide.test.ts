import {test} from "node:test";
import assert from "node:assert/strict";
import {guideConnections, guideThread, displayAliases, sourceLabel} from "../src/lib/field-guide";
import type {Entry} from "../src/lib/journal";
const record:Entry={id:"a",parentId:null,title:"Manifest",body:"Record",assetAlt:null,session:7,sessionPart:1,kind:"handout",aliases:["Register","Available lead"],links:["b","hidden","b"],revision:1,unread:false,canShare:false};
test("guide follows only visible records and honors withdrawal",()=>{
  const other:Entry={...record,id:"b",kind:"fact",links:[],aliases:[]};
  assert.deepEqual(guideConnections(record,[record,other]),[other]);
  assert.deepEqual(guideConnections(record,[record]),[]);
  assert.deepEqual(guideConnections(other,[record,other]),[record]);
  assert.deepEqual(guideConnections(other,[other]),[]);
});
test("guide labels are explicit and preserve original aliases and provenance",()=>{
  assert.equal(guideThread(record),"lead");
  assert.deepEqual(displayAliases(record),["Register"]);
  assert.equal(sourceLabel(record),"Session 7.1");
  assert.equal(guideThread({...record,aliases:["Investigation"]}),"investigation");
  assert.equal(guideThread({...record,aliases:["Lost investigation"]}),null);
});
