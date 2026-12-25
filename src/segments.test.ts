import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import type {Task} from './types.ts'
import {segments} from './segments.ts'

const make = (history: [number, string][]): Task =>
  ({...({} as Task), history})

test('check.mjs example', () => {
  const task = make([[1,'QUEUED'],[2,'RUNNING'],[4,'COMPLETED'],[4,'REVIEW_PENDING'],[5,'APPROVED'],[6,'APPLYING'],[7,'APPLIED']])
  assert.deepEqual(segments(task, 10).map(p => [p.start, p.end, p.state]),
    [[1,2,'QUEUED'],[2,4,'RUNNING'],[4,5,'REVIEW_PENDING'],[5,6,'APPROVED'],[6,7,'APPLYING']])
})

test('ongoing state runs to now; terminal ends', () => {
  assert.deepEqual(segments(make([[3,'QUEUED'],[9,'RUNNING']]), 20),
    [{start:3,end:9,state:'QUEUED'},{start:9,end:20,state:'RUNNING'}])
  assert.deepEqual(segments(make([[3,'QUEUED'],[9,'FAILED']]), 20),
    [{start:3,end:9,state:'QUEUED'}])
})

test('skips zero/negative lengths and preserves feedback loops', () => {
  assert.deepEqual(segments(make([[1,'RUNNING'],[1,'FAILED'],[0,'QUEUED'],[2,'RUNNING'],[3,'APPLIED']]), 10),
    [{start:0,end:2,state:'QUEUED'},{start:2,end:3,state:'RUNNING'}])
  assert.deepEqual(segments(make([]), 10), [])
})

test('does not mutate input', () => {
  const task = make([[1,'A'],[2,'B']])
  const before = JSON.stringify(task)
  segments(task, 5)
  assert.equal(JSON.stringify(task), before)
})
