import {existsSync} from "node:fs"
import {strict as assert} from "node:assert"
let count=0
if (existsSync("src/path.ts")) {
 const {criticalPath}=await import("./src/path.ts")
 const make=(task_id,depends_on,execution_time)=>({task_id,depends_on,execution_time})
 assert.deepEqual(criticalPath([make("B",["A"],4),make("C",[],6),make("A",[],3)]),["A","B"])
 assert.deepEqual(criticalPath([]),[])
 count++
}
if (existsSync("src/segments.ts")) {
 const {segments}=await import("./src/segments.ts")
 const task={created:1,history:[[1,"QUEUED"],[2,"RUNNING"],[4,"COMPLETED"],[4,"REVIEW_PENDING"],[5,"APPROVED"],[6,"APPLYING"],[7,"APPLIED"]]}
 const parts=segments(task,10)
 assert.deepEqual(parts.map(({start,end,state})=>[start,end,state]),[[1,2,"QUEUED"],[2,4,"RUNNING"],[4,5,"REVIEW_PENDING"],[5,6,"APPROVED"],[6,7,"APPLYING"]])
 count++
}
assert(count>0)
console.log("Passed module checks",count)
