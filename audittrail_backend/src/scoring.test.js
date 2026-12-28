import test from 'node:test';
import assert from 'node:assert/strict';
import { assessmentCounts, assessmentScore } from './scoring.js';

test('assessment score uses passed and failed results and reports pending and excluded separately',()=>{
  const counts=assessmentCounts(['passed','passed','failed','pending','pending','excluded']);
  assert.deepEqual(counts,{passed:2,failed:1,pending:2,excluded:1});
  assert.equal(assessmentScore(counts),66.7);
});

test('assessment score matches the 90 to 95 walkthrough and returns no score without eligible results',()=>{
  assert.equal(assessmentScore(assessmentCounts([...Array(18).fill('passed'),...Array(2).fill('failed')])),90);
  assert.equal(assessmentScore(assessmentCounts([...Array(19).fill('passed'),'failed',...Array(3).fill('pending'),...Array(4).fill('excluded')])),95);
  assert.equal(assessmentScore(assessmentCounts(['pending','excluded'])),null);
});
