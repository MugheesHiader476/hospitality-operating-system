// Validates synthetic command bodies against the REAL compiled zod contracts of the POS (no copies).
// Usage: node tools/validate_commands.cjs <commands.jsonl> [contracts.js]
'use strict'
const fs = require('fs'), path = require('path'), readline = require('readline')
const file = process.argv[2]
const contracts = process.argv[3] || path.resolve(__dirname, '../../pos-app/services/core-api/dist/packages/contracts/restaurant.js')
const { restaurantRoutes } = require(contracts)
const support = fs.readFileSync(path.resolve(__dirname, '../../pos-app/packages/restaurant/support.ts'), 'utf8')
const eventNames = new Set([...support.matchAll(/'(restaurant\.[a-z_]+)'/g)].map(m => m[1]))
;(async () => {
  const counts = {}, failures = []
  let n = 0
  for await (const line of readline.createInterface({ input: fs.createReadStream(file) })) {
    if (!line.trim()) continue
    const c = JSON.parse(line); n++
    const route = restaurantRoutes[c.op]
    if (!route) { failures.push({ op: c.op, error: 'unknown operation' }); continue }
    const r = route.input.safeParse(c.body)
    counts[c.op] = (counts[c.op] || 0) + 1
    if (!r.success && failures.length < 20) failures.push({ op: c.op, body: c.body, issues: r.error.issues.slice(0, 3) })
    else if (!r.success) failures.push({ op: c.op })
  }
  let badEvents = []
  const evFile = process.argv[4]
  if (evFile) for (const t of JSON.parse(fs.readFileSync(evFile, 'utf8')).event_types) if (!eventNames.has(t)) badEvents.push(t)
  const out = { commands: n, operations: counts, invalid: failures.length, failures: failures.slice(0, 20), contract_event_kinds: eventNames.size, unknown_event_types: badEvents }
  console.log(JSON.stringify(out))
  process.exit(failures.length || badEvents.length ? 1 : 0)
})()
