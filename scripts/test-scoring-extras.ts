/**
 * Verification script: dismissal legality off no-balls and wides
 * (MCC Law 18.3 / 22.4) + boundary wides + embedded-dismissal accounting.
 *
 * Run: bun scripts/test-scoring-extras.ts
 */
import {
  initState,
  addBatsman,
  setBatsmen,
  setBowler,
  applyBall,
  type LiveMatchState,
} from "../src/lib/scoring"

let passed = 0
let failed = 0

function assert(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`)
  }
}

const match = {
  id: "test-match",
  format: "T20",
  team1Id: "t1",
  team2Id: "t2",
  team1: { id: "t1", shortName: "USA" },
  team2: { id: "t2", shortName: "CAN" },
} as any

function freshState(): { state: LiveMatchState; striker: string; nonStriker: string; bowler: string } {
  let s = initState(match, "t1")
  s = addBatsman(s, "b1", "Alice")
  s = addBatsman(s, "b2", "Bob")
  s = addBatsman(s, "b3", "Carol") // replacement batter
  s = setBatsmen(s, "b1", "b2")
  s = setBowler(s, "bw1", "Bowler X")
  return { state: s, striker: "b1", nonStriker: "b2", bowler: "bw1" }
}

function inn(s: LiveMatchState) {
  return s.innings[s.currentInnings]
}

console.log("\n— Stumped off a wide (Law 22.4: legal) —")
{
  const { state: s0, striker, bowler } = freshState()
  const s = applyBall(s0, {
    kind: "wide",
    dismissal: { wicketType: "stumped", outBatsmanId: striker, dismissal: "st Keep b Bowl" },
  })
  const i = inn(s)
  assert("wicket recorded", i.wickets === 1)
  assert("wide run scored", i.runs === 1)
  assert("no legal ball consumed (re-bowled)", i.balls === 0)
  assert("wide NOT a ball faced", i.batsmen.find((b) => b.id === striker)!.balls === 0)
  assert("bowler credited (stumped)", i.bowlers.find((b) => b.id === bowler)!.wickets === 1)
  assert("bowler conceded +1", i.bowlers.find((b) => b.id === bowler)!.runsConceded === 1)
  assert("extras wides +1", i.extrasWides === 1)
  assert("FoW recorded", i.fallOfWickets.length === 1 && i.fallOfWickets[0].score === 1)
  assert("out batsman marked out", i.batsmen.find((b) => b.id === striker)!.out === true)
  assert("commentary notes off a wide", s.commentary[0].text.includes("off a wide"))
}

console.log("\n— Bowled off a no-ball (Law 18.3: ILLEGAL → survives) —")
{
  const { state: s0, striker, bowler } = freshState()
  const s = applyBall(s0, {
    kind: "noball",
    dismissal: { wicketType: "bowled", outBatsmanId: striker, dismissal: "b Bowl" },
  })
  const i = inn(s)
  assert("no wicket recorded", i.wickets === 0)
  assert("batsman survives", i.batsmen.find((b) => b.id === striker)!.out === false)
  assert("+1 penalty scored", i.runs === 1)
  assert("no-ball IS a ball faced", i.batsmen.find((b) => b.id === striker)!.balls === 1)
  assert("no legal ball consumed", i.balls === 0)
  assert("bowler NOT credited", i.bowlers.find((b) => b.id === bowler)!.wickets === 0)
  assert("free hit triggered (T20)", i.freeHit === true)
  assert("commentary says survives", s.commentary[0].text.includes("survives"))
}

console.log("\n— Run-out off a no-ball (legal, non-striker) —")
{
  const { state: s0, striker, nonStriker, bowler } = freshState()
  const s = applyBall(s0, {
    kind: "noball",
    dismissal: { wicketType: "runout", outBatsmanId: nonStriker, dismissal: "run out (F)" },
  })
  const i = inn(s)
  assert("wicket recorded", i.wickets === 1)
  assert("bowler NOT credited (run-out)", i.bowlers.find((b) => b.id === bowler)!.wickets === 0)
  assert("striker faced the no-ball (+1 ball)", i.batsmen.find((b) => b.id === striker)!.balls === 1)
  assert("out batsman is the non-striker", i.batsmen.find((b) => b.id === nonStriker)!.out === true)
  assert("no legal ball consumed", i.balls === 0)
  assert("+1 penalty scored", i.runs === 1)
}

console.log("\n— Boundary wide (5 wides, all vs bowler, no strike rotation) —")
{
  const { state: s0, striker } = freshState()
  const s = applyBall(s0, { kind: "wide", runs: 4 })
  const i = inn(s)
  assert("total 5 runs", i.runs === 5)
  assert("extras wides 5", i.extrasWides === 5)
  assert("bowler conceded 5", i.bowlers[0].runsConceded === 5)
  assert("bowler wides 5", i.bowlers[0].wides === 5)
  assert("no ball faced", i.batsmen.find((b) => b.id === striker)!.balls === 0)
  assert("no legal ball consumed", i.balls === 0)
  assert("no strike rotation (4 runs, even)", s.strikerId === striker)
}

console.log("\n— Wide + 1 run run (strike rotates) —")
{
  const { state: s0, striker, nonStriker } = freshState()
  const s = applyBall(s0, { kind: "wide", runs: 1 })
  const i = inn(s)
  assert("total 2 runs", i.runs === 2)
  assert("strike rotated (1 run, odd)", s.strikerId === nonStriker && s.nonStrikerId === striker)
}

console.log("\n— Plain wide backward compat (no rotation) —")
{
  const { state: s0, striker } = freshState()
  const s = applyBall(s0, { kind: "wide" })
  const i = inn(s)
  assert("total 1 run", i.runs === 1)
  assert("no strike rotation", s.strikerId === striker)
  assert("commentary 'Wide (+1)'", s.commentary[0].text.includes("Wide (+1)"))
}

console.log("\n— Caught off a wide (Law 22.4: ILLEGAL → survives) —")
{
  const { state: s0, striker } = freshState()
  const s = applyBall(s0, {
    kind: "wide",
    dismissal: { wicketType: "caught", outBatsmanId: striker, dismissal: "c F b Bowl" },
  })
  const i = inn(s)
  assert("no wicket", i.wickets === 0)
  assert("batsman survives", i.batsmen.find((b) => b.id === striker)!.out === false)
  assert("wide still scores", i.runs === 1)
}

console.log("\n— Free-hit rejection unchanged (legal delivery after no-ball) —")
{
  const { state: s0, striker } = freshState()
  const s1 = applyBall(s0, { kind: "noball" }) // free hit pending
  assert("free hit pending", inn(s1).freeHit === true)
  const s2 = applyBall(s1, {
    kind: "wicket",
    wicketType: "bowled",
    outBatsmanId: striker,
    dismissal: "b Bowl",
  })
  const i2 = inn(s2)
  assert("wicket rejected on free hit", i2.wickets === 0)
  assert("free hit consumed", i2.freeHit === false)
  assert("survival commentary", s2.commentary[0].text.includes("survives"))
}

console.log("\n— Obstructing the field off a no-ball (legal) —")
{
  const { state: s0, striker } = freshState()
  const s = applyBall(s0, {
    kind: "noball",
    dismissal: { wicketType: "obstructing", outBatsmanId: striker, dismissal: "obstructing the field" },
  })
  const i = inn(s)
  assert("wicket recorded", i.wickets === 1)
  assert("bowler NOT credited (obstructing)", i.bowlers[0].wickets === 0)
  assert("out flag set", i.batsmen.find((b) => b.id === striker)!.out === true)
}

console.log("\n— Hit the ball twice off a wide (legal) —")
{
  const { state: s0, striker } = freshState()
  const s = applyBall(s0, {
    kind: "wide",
    dismissal: { wicketType: "hitTwice", outBatsmanId: striker, dismissal: "hit the ball twice" },
  })
  const i = inn(s)
  assert("wicket recorded", i.wickets === 1)
  assert("bowler NOT credited", i.bowlers[0].wickets === 0)
}

console.log("\n— Retired hurt off a wide (not a dismissal, may return) —")
{
  const { state: s0, striker } = freshState()
  const s = applyBall(s0, {
    kind: "wide",
    dismissal: { wicketType: "retiredHurt", outBatsmanId: striker, dismissal: "retired hurt" },
  })
  const i = inn(s)
  assert("no wicket counted", i.wickets === 0)
  assert("slot cleared for replacement", s.strikerId === null)
  assert("retiredHurt flag set (may return)", i.batsmen.find((b) => b.id === striker)!.retiredHurt === true)
  assert("out flag NOT set", i.batsmen.find((b) => b.id === striker)!.out === false)
  assert("wide still scored", i.runs === 1)
}

console.log("\n— Wicket-off-wide reaches all out → innings ends —")
{
  const { state: s0 } = freshState()
  let s = applyBall(s0, { kind: "run", runs: 0 })
  // Force 9 wickets via legal run-outs: run out whoever is on strike,
  // then bring a replacement in at the cleared slot.
  for (let w = 0; w < 9; w++) {
    // Each run-out is a LEGAL delivery — after 6 the over completes and the
    // engine awaits a new bowler, so re-set one whenever needed.
    if (!s.bowlerId) s = setBowler(s, "bw1", "Bowler X")
    const outId = s.strikerId ?? s.nonStrikerId
    if (!outId) break
    s = applyBall(s, {
      kind: "wicket",
      wicketType: "runout",
      outBatsmanId: outId,
      dismissal: "run out",
    })
    const newId = `wk${w}`
    s = addBatsman(s, newId, `P${w}`)
    if (!s.strikerId) s = { ...s, strikerId: newId }
    else if (!s.nonStrikerId) s = { ...s, nonStrikerId: newId }
  }
  assert("9 wickets fallen", inn(s).wickets === 9, `got ${inn(s).wickets}`)
  // Now the 10th wicket comes off a wide (stumped)
  const outId = s.strikerId ?? ""
  const sFinal = applyBall(s, {
    kind: "wide",
    dismissal: { wicketType: "stumped", outBatsmanId: outId, dismissal: "st K b B" },
  })
  assert("10th wicket counted in ended innings", sFinal.innings[0].wickets === 10, `got ${sFinal.innings[0].wickets}`)
  assert("innings ended → 2nd innings started (chase)", sFinal.currentInnings === 1, `currentInnings=${sFinal.currentInnings}`)
  assert("all-out commentary", sFinal.commentary.some((c) => c.text.includes("all out")))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed > 0 ? 1 : 0)
