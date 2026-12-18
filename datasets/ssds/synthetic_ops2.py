"""Synthetic restaurant operations v2 (P8A.2 §14): the v1 discrete-event simulation (kept unchanged; its 10,002
sessions stay the reference set) plus scenarios that v1 lacked, each expressed only through real REST_* contracts and
real outbox event names:
  split_bill            item splits: REST_BILL_ISSUE with `lines` (event restaurant.bill_split), remainder bill without lines
  delayed_arrival       guest calls ahead: REST_RESERVATION_MODIFY to a later start (version 2 -> 3), arrives late
  staff_reassignment    REST_SESSION_ASSIGN mid-session (shift change / workload balancing)
  long_session          extended dwell before the bill
  kitchen_congestion    preparation time scales with concurrent tickets in the branch (queueing effect)
  partial_delivery      lines of one order served at visibly different times (recorded from the simulation)
  observation_noise     an advisory synthetic table-occupancy observation stream with injected misses, false positives
                        and stale readings, kept separate from commands (never written to the POS)
Not simulated here (needs the real database): reservation conflicts / availability rejection. Those paths are
covered by the Phase 7 guarded suites against disposable PostgreSQL. Simulated durations and demand are NOT
measurements of real restaurants."""
from __future__ import annotations
import heapq
import json
from collections import Counter, defaultdict
from datetime import timedelta
from pathlib import Path

from .synthetic_ops import BASE, Sim, check_invariants

GENERATOR = "synthetic_ops_v2"


class Sim2(Sim):
    def __init__(self, seed, branch, n_tables):
        super().__init__(seed, branch, n_tables)
        self.active_lines = 0
        self.tags: dict[int, set] = defaultdict(set)
        self.bills: dict[int, dict] = {}
        self.observations: list[dict] = []
        self.inflight: list[float] = []

    # --- kitchen congestion: preparation time scales with in-flight lines in the branch (lines not yet served)
    def order(self, t, sid, extra):
        from . import synthetic_ops as v1
        s = self.sessions[sid]
        while self.inflight and self.inflight[0] <= t:
            heapq.heappop(self.inflight)
        load = len(self.inflight)
        factor = 1.0 + min(1.0, max(0.0, load - 12) / 24.0)       # no slowdown below 12 in-flight lines, up to 2x
        before = set(s["lines"])
        saved = v1.MENU
        v1.MENU = [(i, r, p, prep * factor) for i, r, p, prep in saved]
        try:
            super().order(t, sid, extra)
        finally:
            v1.MENU = saved
        new = [s["lines"][k] for k in s["lines"] if k not in before]
        for l in new:
            if l["status"] == "served":
                heapq.heappush(self.inflight, l["served_at"])
        if factor >= 1.25:
            self.tags[sid].add("kitchen_congestion")
        served = sorted(l["served_at"] for l in new if l["status"] == "served")
        if len(served) >= 2 and served[-1] - served[0] >= 15:
            self.tags[sid].add("partial_delivery")
        s["congestion_factor"] = max(s.get("congestion_factor", 1.0), round(factor, 2))

    def seat(self, t, kind, party, tables, res, waitlist=None):
        super().seat(t, kind, party, tables, res, waitlist)
        sid = self.ids["session"]
        s = self.sessions[sid]
        if self.rng.random() < 0.10:
            tr = t + self.rng.uniform(10, 40)
            nw = self.rng.choice([w for w in self.waiters if w != s["waiter"]] or self.waiters)
            self.cmd(tr, "REST_SESSION_ASSIGN", {"id": sid, "waiterId": nw, "reason": "Synthetic: shift change / workload balancing"}, session=sid)
            self.ev(tr, "restaurant.waiter_assigned", session=sid)
            s["waiter_history"] = [s["waiter"], nw]
            self.tags[sid].add("staff_reassignment")
        self._observe(t, sid, "occupied")

    def bill(self, t, sid):
        s = self.sessions[sid]
        if "long" not in s and self.rng.random() < 0.05:
            s["long"] = True
            self.tags[sid].add("long_session")
            self.at(t + self.rng.uniform(60, 180), self.bill, sid)
            return
        served = [(lid, l) for lid, l in s["lines"].items() if l["status"] == "served"]
        if s["party"] >= 2 and len(served) >= 2 and self.rng.random() < 0.2:
            self._split_bill(t, sid, served)
            return
        prev = self.ids["bill"]
        super().bill(t, sid)
        bid = self.ids["bill"]
        if bid == prev:
            return                                     # nothing billable (all lines cancelled): v1 issued no bill
        self.bills[bid] = {"session": sid, "lines": [lid for lid, _ in served], "due_minor": s["subtotal_minor"], "settled": True}

    def _split_bill(self, t, sid, served):
        s = self.sessions[sid]
        self.cmd(t, "REST_SERVICE", {"id": sid, "kind": "bill_requested", "reason": "Synthetic: bill requested (separate payments)"}, session=sid)
        self.ev(t, "restaurant.bill_requested", session=sid)
        k = min(len(served), self.rng.randint(2, min(4, s["party"])))
        ids = [lid for lid, _ in served]
        self.rng.shuffle(ids)
        groups = [sorted(ids[i::k]) for i in range(k)]
        tb = t + self.rng.uniform(1, 4)
        s["subtotal_minor"] = sum(l["price"] * l["qty"] for _, l in served)
        for gi, g in enumerate(groups):
            bid = self.nid("bill")
            explicit = gi < len(groups) - 1                  # last group: remainder bill without `lines`
            body = {"id": sid, "lines": g} if explicit else {"id": sid}
            self.cmd(tb, "REST_BILL_ISSUE", body, session=sid, bill=bid)
            self.ev(tb, "restaurant.bill_split" if explicit else "restaurant.bill_issued", session=sid, bill=bid)
            due_minor = sum(s["lines"][lid]["price"] * s["lines"][lid]["qty"] for lid in g)
            due = round(due_minor / 100, 2)
            tpay = tb + self.rng.uniform(0.5, 4)
            self.cmd(tpay, "REST_PAYMENT", {"id": bid, "tender": due, "expectedDue": due}, session=sid, bill=bid)
            self.ev(tpay, "restaurant.payment_recorded", session=sid, bill=bid)
            self.ev(tpay, "restaurant.bill_settled", session=sid, bill=bid)
            self.bills[bid] = {"session": sid, "lines": g, "due_minor": due_minor, "settled": True}
            tb = tpay + self.rng.uniform(0.2, 1.5)
        s["settled"] = tb
        self.tags[sid].add("split_bill")
        self.at(tb + self.rng.uniform(0.5, 10), self.depart, sid)

    def depart(self, t, sid):
        super().depart(t, sid)
        self._observe(t, sid, "empty")

    def _observe(self, t, sid, truth):
        """Advisory synthetic camera observation of the session's first table, with injected errors."""
        s = self.sessions[sid]
        tid = s["tables"][0]
        u = self.rng.random()
        if u < 0.04:
            obs, err = ("empty" if truth == "occupied" else "occupied"), "wrong_state"
        elif u < 0.08:
            obs, err = "unknown", "obstructed"
        else:
            obs, err = truth, None
        lag = self.rng.uniform(0.05, 0.5) if self.rng.random() > 0.05 else self.rng.uniform(5, 15)   # 5% stale
        self.observations.append({"t": round(t + lag, 2), "ts": (BASE + timedelta(minutes=t + lag)).isoformat(), "branch": self.branch, "table": tid,
                                  "observation": obs, "truth": truth, "injected_error": err, "staleness_min": round(lag, 2),
                                  "confidence": round(self.rng.uniform(0.55, 0.99) if err is None else self.rng.uniform(0.3, 0.8), 2),
                                  "provenance": "synthetic_observation", "advisory": True})
        if err:
            self.tags[sid].add("observation_noise")


def check_v2(events, commands, bills) -> list[str]:
    """v1 invariants (with split-bill events treated as issues) plus bill coverage: every served line billed exactly
    once per session and every bill settled."""
    ev2 = [dict(e, type="restaurant.bill_issued") if e["type"] == "restaurant.bill_split" else e for e in events
           if e["type"] != "restaurant.reservation_modified"]
    errs = [x for x in check_invariants(ev2, commands)]
    seq = defaultdict(list)
    for e in sorted(events, key=lambda e: (e["branch"], e["t"])):
        if "reservation" in e:
            seq[(e["branch"], e["reservation"])].append(e["type"])
    for k, s_ in seq.items():
        if "restaurant.reservation_modified" in s_:
            i = s_.index("restaurant.reservation_modified")
            if s_[:i] != ["restaurant.reservation_held", "restaurant.reservation_confirmed"] or "restaurant.reservation_arrived" not in s_[i:]:
                errs.append(f"modify out of order {k}: {s_}")
    served = defaultdict(set)
    for e in events:
        if e["type"] == "restaurant.item_served":
            served[(e["branch"], e["session"])].add(e["line"])
    billed = defaultdict(list)
    for (branch, bid), b in bills.items():
        billed[(branch, b["session"])] += b["lines"]
        if not b["settled"]:
            errs.append(f"bill not settled {branch}/{bid}")
    for k, lines in billed.items():
        if len(lines) != len(set(lines)):
            errs.append(f"line billed twice {k}")
        if set(lines) != served[k]:
            errs.append(f"billed lines != served lines {k}")
    return errs


def generate(root, n_sessions: int, seed: int) -> dict:
    from .manifest import atomic_write, sha256_file, write_json, write_parquet
    out = Path(root) / "synthetic" / "ops_v2"
    out.mkdir(parents=True, exist_ok=True)
    events, commands, sessions, observations = [], [], [], []
    bills = {}
    per_branch = n_sessions // 2
    tag_counts = Counter()
    for branch, n_tables in ((1, 14), (2, 20)):
        sim = Sim2(seed, branch, n_tables)
        d = 0
        while sim.ids["session"] < per_branch and d < 400:
            sim.day(d, per_branch)
            d += 1
        while sim.q:
            t, _, fn, a = heapq.heappop(sim.q)
            if fn in (sim.arrival, sim.arrival_retry):
                continue
            fn(t, *a)
        _delays(sim)
        events += sim.events
        commands += sim.commands
        observations += sim.observations
        bills.update({(branch, k): v for k, v in sim.bills.items()})
        for s in sim.sessions.values():
            tags = sorted(sim.tags[s["id"]])
            tag_counts.update(tags)
            sessions.append({"branch": branch, "session": s["id"], "kind": s["kind"], "party": s["party"], "tables": json.dumps(s["tables"]),
                             "waiter": s["waiter"], "reservation": s["reservation"], "opened_min": round(s["opened"], 2),
                             "departed_min": round(s.get("departed", -1), 2), "closed_min": round(s.get("closed", -1), 2),
                             "lines": len(s["lines"]), "cancelled_lines": sum(l["status"] == "cancelled" for l in s["lines"].values()),
                             "subtotal_minor": s["subtotal_minor"], "duration_min": round(s.get("departed", s["opened"]) - s["opened"], 2),
                             "scenarios": json.dumps(tags), "congestion_factor": s.get("congestion_factor", 1.0),
                             "origin": "synthetic", "generator": GENERATOR, "seed": seed})
    errs = check_v2(events, commands, bills)
    events.sort(key=lambda e: (e["branch"], e["t"]))
    commands.sort(key=lambda c: (c["branch"], c["t"]))
    write_parquet([{**e, "origin": "synthetic"} for e in events], out / "events.parquet")
    write_parquet(sessions, out / "sessions.parquet")
    write_parquet(observations, out / "observations_advisory.parquet")
    atomic_write(out / "commands.jsonl", "".join(json.dumps(c, sort_keys=True) + "\n" for c in commands))
    obs_err = Counter(o["injected_error"] or "none" for o in observations)
    manifest = {"generator": GENERATOR, "seed": seed, "sessions": len(sessions), "events": len(events), "commands": len(commands),
                "event_types": sorted({e["type"] for e in events}), "scenario_sessions": dict(tag_counts),
                "operations": dict(Counter(c["op"] for c in commands)), "observations": len(observations), "observation_errors": dict(obs_err),
                "invariant_violations": len(errs), "violations_sample": errs[:20],
                "note": "Synthetic. Durations, demand and error rates are simulation parameters, not measurements.",
                "files": {p.name: sha256_file(p) for p in sorted(out.iterdir()) if p.suffix in (".parquet", ".jsonl")}}
    write_json(out / "manifest.json", manifest)
    return {k: manifest[k] for k in ("sessions", "events", "commands", "scenario_sessions", "invariant_violations", "violations_sample")}


def _delays(sim: Sim2, frac: float = 0.06):
    """Delayed arrivals: for a fraction of seated reservations, insert REST_RESERVATION_MODIFY (version 2 -> 3) ahead
    of the original slot, moving the start to the 15-minute slot the guest actually arrived in. Only reservations
    whose arrival is >= 20 min after the booked start are eligible (the call explains the lateness)."""
    from datetime import datetime
    book = {c["reservation"]: c for c in sim.commands if c["op"] == "REST_RESERVATION_BOOK"}
    arrive = {c["reservation"]: c for c in sim.commands if c["op"] == "REST_RESERVATION_ARRIVE"}
    other_versioned = {c["reservation"] for c in sim.commands if c["op"] in ("REST_RESERVATION_CANCEL",) and "reservation" in c}
    for rid, a in arrive.items():
        if rid in other_versioned or rid not in book or sim.rng.random() > 0.6:
            continue
        b = book[rid]
        start = datetime.strptime(b["body"]["start"], "%Y-%m-%dT%H:%M").replace(tzinfo=BASE.tzinfo)
        slot_min = (start - BASE).total_seconds() / 60
        late = a["t"] - slot_min
        if late < 10:
            continue
        new_start = (BASE + timedelta(minutes=int(a["t"] // 15 * 15))).strftime("%Y-%m-%dT%H:%M")
        if new_start == b["body"]["start"]:
            continue
        tcall = slot_min - sim.rng.uniform(5, 30)
        body = {"id": rid, "version": 2, "start": new_start, "offset": "+00:00", "party": b["body"]["party"], "accessible": False,
                "guest": b["body"]["guest"], "notes": "", "occasion": "", "reason": "Synthetic: guest called, running late"}
        sim.cmd(tcall, "REST_RESERVATION_MODIFY", body, reservation=rid)
        sim.ev(tcall, "restaurant.reservation_modified", reservation=rid)
        sid = next((c["session"] for c in sim.commands if c["op"] == "REST_RESERVATION_SEAT" and c.get("reservation") == rid), None)
        if sid is not None:
            sim.tags[sid].add("delayed_arrival")
