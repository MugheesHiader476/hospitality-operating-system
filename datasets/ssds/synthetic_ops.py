"""Deterministic synthetic restaurant operations (software testing and forecasting-pipeline development ONLY).
A discrete-event simulation emits (a) contract-shaped command bodies for the real REST_* routes and (b) the real
outbox event names, then validates domain invariants re-derived from the events. Simulated outcomes are not evidence
of real demand, timing or forecasting accuracy. Contacts use reserved .invalid / zero-number patterns.
Not modelled: tax, discounts, refunds, stock, layout edits, multi-day reservations."""
from __future__ import annotations
import heapq
import json
import random
from collections import defaultdict
from datetime import datetime, timedelta, timezone

GENERATOR = "synthetic_ops_v1"
BASE = datetime(2026, 1, 5, tzinfo=timezone.utc)
MENU = [(i + 1, 1, p, prep) for i, (p, prep) in enumerate([(450, 4), (650, 6), (900, 9), (1200, 14), (1450, 16), (1800, 18), (2200, 22),
                                                           (2400, 25), (350, 2), (500, 3), (750, 8), (300, 1)])]


class Sim:
    def __init__(self, seed: int, branch: int, n_tables: int):
        self.rng = random.Random(seed * 1000 + branch)
        self.branch = branch
        caps = [2, 2, 4, 4, 4, 6, 2, 4, 8, 4, 2, 6, 4, 4, 2, 6, 4, 2, 4, 8]
        self.tables = {t + 1: {"capacity": caps[t % len(caps)], "readiness": "ready", "session": None, "last_closed": True} for t in range(n_tables)}
        self.adjacent = [(t, t + 1) for t in range(1, n_tables, 2)]
        self.waiters = list(range(1, 6))
        self.events, self.commands = [], []
        self.ids = defaultdict(int)
        self.q = []
        self.seq = 0
        self.waitlist = []
        self.sessions = {}

    def nid(self, kind):
        self.ids[kind] += 1
        return self.ids[kind]

    def at(self, t: float, fn, *a):
        self.seq += 1
        heapq.heappush(self.q, (t, self.seq, fn, a))

    def ts(self, t):
        return (BASE + timedelta(minutes=t)).isoformat()

    def ev(self, t, type_, **ref):
        self.events.append({"t": round(t, 2), "ts": self.ts(t), "branch": self.branch, "type": type_, **ref})

    def cmd(self, t, op, body, **ref):
        self.commands.append({"t": round(t, 2), "branch": self.branch, "op": op, "body": body, **ref})

    # ---------------------------------------------------------------- allocation
    def free_tables(self, party):
        ok = [tid for tid, x in self.tables.items() if x["readiness"] == "ready" and x["session"] is None and x["capacity"] >= party]
        return sorted(ok, key=lambda t: (self.tables[t]["capacity"], t))

    def free_pair(self, party):
        for a, b in self.adjacent:
            ta, tb = self.tables[a], self.tables[b]
            if all(x["readiness"] == "ready" and x["session"] is None for x in (ta, tb)) and ta["capacity"] + tb["capacity"] >= party:
                return [a, b]
        return None

    # ---------------------------------------------------------------- arrivals
    def arrival(self, t, kind, party, res=None):
        if kind == "reservation":
            self.ev(t, "restaurant.reservation_arrived", reservation=res)
            self.cmd(t, "REST_RESERVATION_ARRIVE", {"id": res}, reservation=res)
        tables = self.free_tables(party)
        combo = None
        if not tables and party > 6 and kind == "reservation":
            combo = self.free_pair(party)
        if tables or combo:
            self.seat(t, kind, party, combo or [tables[0]], res)
        elif kind == "walk_in" and party <= 8:
            wid = self.nid("waitlist")
            self.cmd(t, "REST_WAITLIST_JOIN", {"party": party, "guest": {"name": f"Synthetic walk-in {wid}", "phone": ""}, "accessible": False, "notes": ""}, waitlist=wid)
            self.ev(t, "restaurant.waitlist_joined", waitlist=wid)
            patience = self.rng.uniform(10, 45)
            self.waitlist.append({"id": wid, "party": party, "since": t, "patience": patience})
            self.at(t + patience, self.give_up, wid)
        elif kind == "reservation":
            self.at(t + 5, self.arrival_retry, party, res, 1)
        # walk-ins larger than 8 with no table simply leave (not recorded: no command exists for an unrecorded walk-away)

    def arrival_retry(self, t, party, res, n):
        tables, combo = self.free_tables(party), (self.free_pair(party) if party > 6 else None)
        if tables or combo:
            self.seat(t, "reservation", party, combo or [tables[0]], res)
        elif n < 6:
            self.at(t + 5, self.arrival_retry, party, res, n + 1)
        else:
            reason = "Synthetic: no table within 30 minutes"
            self.cmd(t, "REST_RESERVATION_CANCEL", {"id": res, "version": 2, "reason": reason}, reservation=res)
            self.ev(t, "restaurant.reservation_cancelled", reservation=res)

    def give_up(self, t, wid):
        w = next((x for x in self.waitlist if x["id"] == wid), None)
        if w:
            self.waitlist.remove(w)
            self.cmd(t, "REST_WAITLIST_END", {"id": wid, "outcome": "left", "reason": "Synthetic: waited too long"}, waitlist=wid)
            self.ev(t, "restaurant.waitlist_ended", waitlist=wid)

    def offer_waitlist(self, t):
        for w in list(self.waitlist):
            tables = self.free_tables(w["party"])
            if not tables:
                continue
            self.waitlist.remove(w)
            self.cmd(t, "REST_WAITLIST_OFFER", {"id": w["id"]}, waitlist=w["id"])
            self.ev(t, "restaurant.waitlist_offered", waitlist=w["id"])
            if self.rng.random() < 0.9:
                self.cmd(t + 1, "REST_WAITLIST_ACCEPT", {"id": w["id"], "waiterId": None}, waitlist=w["id"])
                self.ev(t + 1, "restaurant.waitlist_accepted", waitlist=w["id"])
                self.seat(t + 1, "waitlist", w["party"], [tables[0]], None, waitlist=w["id"])
            else:
                self.cmd(t + 1, "REST_WAITLIST_END", {"id": w["id"], "outcome": "declined", "reason": "Synthetic: declined offer"}, waitlist=w["id"])
                self.ev(t + 1, "restaurant.waitlist_declined", waitlist=w["id"])

    # ---------------------------------------------------------------- session lifecycle
    def seat(self, t, kind, party, tables, res, waitlist=None):
        sid = self.nid("session")
        waiter = self.rng.choice(self.waiters)
        for tid in tables:
            self.tables[tid]["session"] = sid
            self.tables[tid]["last_closed"] = False
        s = {"id": sid, "kind": kind, "party": party, "tables": tables, "waiter": waiter, "reservation": res, "waitlist": waitlist,
             "opened": t, "lines": {}, "orders": [], "subtotal_minor": 0}
        self.sessions[sid] = s
        if kind == "reservation":
            body = {"id": res, "waiterId": waiter}
            if len(tables) > 1:
                body["manual"] = {"tables": tables, "reason": "Synthetic: combined adjacent tables"}
            self.cmd(t, "REST_RESERVATION_SEAT", body, reservation=res, session=sid)
            self.ev(t, "restaurant.reservation_seated", reservation=res, session=sid)
        elif kind == "walk_in":
            self.cmd(t, "REST_SESSION_OPEN", {"mode": "dine-in", "guests": party, "tableId": tables[0], "waiterId": waiter}, session=sid)
        self.ev(t, "restaurant.session_opened", session=sid)
        for tid in tables:
            self.ev(t, "restaurant.table_assigned", session=sid, table=tid)
        self.ev(t, "restaurant.waiter_assigned", session=sid)
        self.at(t + self.rng.uniform(3, 12), self.order, sid, False)

    def order(self, t, sid, extra):
        s = self.sessions[sid]
        oid = self.nid("order")
        n = max(1, min(40, int(self.rng.gauss(s["party"] * 1.6, 1.2))) if not extra else self.rng.randint(1, 3))
        lines = []
        for _ in range(n):
            item, rev, price, prep = self.rng.choice(MENU)
            lid = self.nid("line")
            qty = 1 if self.rng.random() < 0.9 else 2
            s["lines"][lid] = {"item": item, "price": price, "qty": qty, "prep": prep, "status": "draft", "order": oid}
            lines.append({"itemId": item, "revision": rev, "quantity": qty, "options": [], "course": "", "instructions": ""})
        if not extra:
            self.cmd(t, "REST_ORDER_CREATE", {"sessionId": sid, "lines": lines}, session=sid, order=oid)
            self.ev(t, "restaurant.order_created", session=sid, order=oid)
        else:
            first = s["orders"][0]
            oid = first
            for lid in [k for k, v in s["lines"].items() if v["order"] not in s["orders"]]:
                s["lines"][lid]["order"] = first
            self.cmd(t, "REST_ORDER_ADD", {"id": first, "lines": lines}, session=sid, order=first)
            self.ev(t, "restaurant.order_item_added", session=sid, order=first)
        if oid not in s["orders"]:
            s["orders"].append(oid)
        t2 = t + self.rng.uniform(0.5, 3)
        self.cmd(t2, "REST_ORDER_SUBMIT", {"id": oid}, session=sid, order=oid)
        self.ev(t2, "restaurant.order_submitted", session=sid, order=oid)
        self.ev(t2, "restaurant.ticket_created", session=sid, order=oid)
        for lid, l in s["lines"].items():
            if l["status"] != "draft":
                continue
            l["status"] = "submitted"
            self.ev(t2, "restaurant.inventory_reserved", session=sid, line=lid)
            if self.rng.random() < 0.03:                      # cancelled before preparation: stock released
                tc = t2 + self.rng.uniform(0.2, 1.5)
                self.cmd(tc, "REST_ITEM_CANCEL", {"id": lid, "reason": "Synthetic: guest changed order"}, session=sid, line=lid)
                self.ev(tc, "restaurant.order_item_cancelled", session=sid, line=lid)
                self.ev(tc, "restaurant.inventory_released", session=sid, line=lid)
                l["status"] = "cancelled"
                continue
            ta = t2 + self.rng.uniform(2, 6)       # > max cancel time: cancellation always precedes acceptance
            tp_ = ta + self.rng.uniform(0.5, 3)
            tr = tp_ + l["prep"] * self.rng.uniform(0.7, 1.4)
            tcol = tr + self.rng.uniform(0.3, 4)
            tsv = tcol + self.rng.uniform(0.3, 2)
            for tt, op, stage, evt in ((ta, "REST_KITCHEN_STEP", "accepted", "restaurant.kitchen_accepted"),
                                       (tp_, "REST_KITCHEN_STEP", "preparing", "restaurant.kitchen_preparing"),
                                       (tr, "REST_KITCHEN_STEP", "ready", "restaurant.kitchen_ready"),
                                       (tcol, "REST_DELIVERY", "collected", "restaurant.item_collected"),
                                       (tsv, "REST_DELIVERY", "served", "restaurant.item_served")):
                self.cmd(tt, op, {"id": lid, "stage": stage}, session=sid, line=lid)
                self.ev(tt, evt, session=sid, line=lid)
                if stage == "preparing":
                    self.ev(tt, "restaurant.inventory_consumed", session=sid, line=lid)
            l["status"] = "served"
            l["served_at"] = tsv
        last = max((l.get("served_at", t2) for l in s["lines"].values()), default=t2)
        if not extra and self.rng.random() < 0.3:
            self.at(last + self.rng.uniform(5, 20), self.order, sid, True)
        else:
            self.at(last + self.rng.uniform(10, 40) * (1 + s["party"] / 6), self.bill, sid)

    def bill(self, t, sid):
        s = self.sessions[sid]
        if not any(l["status"] == "served" for l in s["lines"].values()):
            self.at(t, self.depart, sid)          # everything cancelled: nothing billable, no zero bill/payment
            return
        if self.rng.random() < 0.15:
            self.cmd(t - 1, "REST_SERVICE", {"id": sid, "kind": "assistance", "reason": "Synthetic: guest asked for help"}, session=sid)
            self.ev(t - 1, "restaurant.assistance_logged", session=sid)
        self.cmd(t, "REST_SERVICE", {"id": sid, "kind": "bill_requested", "reason": "Synthetic: bill requested"}, session=sid)
        self.ev(t, "restaurant.bill_requested", session=sid)
        subtotal = sum(l["price"] * l["qty"] for l in s["lines"].values() if l["status"] == "served")
        s["subtotal_minor"] = subtotal
        bid = self.nid("bill")
        tb = t + self.rng.uniform(1, 4)
        self.cmd(tb, "REST_BILL_ISSUE", {"id": sid}, session=sid, bill=bid)
        self.ev(tb, "restaurant.bill_issued", session=sid, bill=bid)
        tpay = tb + self.rng.uniform(1, 8)
        due = round(subtotal / 100, 2)
        tender = due if self.rng.random() < 0.7 else round(due + self.rng.choice([1, 5, 10, 20]), 2)
        self.cmd(tpay, "REST_PAYMENT", {"id": bid, "tender": tender, "expectedDue": due}, session=sid, bill=bid)
        self.ev(tpay, "restaurant.payment_recorded", session=sid, bill=bid)
        self.ev(tpay, "restaurant.bill_settled", session=sid, bill=bid)
        s["settled"] = tpay
        self.at(tpay + self.rng.uniform(0.5, 10), self.depart, sid)

    def depart(self, t, sid):
        s = self.sessions[sid]
        self.cmd(t, "REST_SESSION_DEPART", {"id": sid}, session=sid)
        for tid in s["tables"]:
            self.tables[tid]["session"] = None
            self.tables[tid]["readiness"] = "dirty"
            self.ev(t, "restaurant.table_vacated", session=sid, table=tid)
        self.ev(t, "restaurant.session_departed", session=sid)
        if s["reservation"]:
            self.ev(t, "restaurant.reservation_completed", reservation=s["reservation"], session=sid)
        s["departed"] = t
        tc = t + self.rng.uniform(0.2, 2)
        self.cmd(tc, "REST_SESSION_CLOSE", {"id": sid}, session=sid)
        self.ev(tc, "restaurant.session_closed", session=sid)
        s["closed"] = tc
        for tid in s["tables"]:
            self.tables[tid]["last_closed"] = True
            self.at(tc + self.rng.uniform(1, 12), self.clean, tid, "cleaning")

    def clean(self, t, tid, stage):
        tb = self.tables[tid]
        self.cmd(t, "REST_CLEAN", {"id": tid, "stage": stage}, table=tid)
        self.ev(t, f"restaurant.table_{'cleaning' if stage == 'cleaning' else 'ready'}", table=tid)
        tb["readiness"] = stage
        if stage == "cleaning":
            self.at(t + self.rng.uniform(2, 8), self.clean, tid, "ready")
        else:
            self.offer_waitlist(t)

    # ---------------------------------------------------------------- day
    def day(self, d: int, max_sessions: int):
        start = d * 1440
        profile = [(11 * 60, 14 * 60, 0.9), (14 * 60, 18 * 60, 0.25), (18 * 60, 22 * 60, 1.2)]
        for a, b, rate in profile:
            t = start + a
            while True:
                t += self.rng.expovariate(rate / 4.0)
                if t >= start + b:
                    break
                party = min(12, max(1, int(self.rng.lognormvariate(0.9, 0.45))))
                if self.rng.random() < 0.35:
                    res = self.nid("reservation")
                    slot = start + int((t - start) // 15 * 15)
                    lead = self.rng.uniform(60, 2 * 1440)
                    local = (BASE + timedelta(minutes=slot)).strftime("%Y-%m-%dT%H:%M")
                    self.cmd(slot - lead, "REST_RESERVATION_BOOK", {"start": local, "offset": "+00:00", "party": party, "accessible": False,
                             "guest": {"name": f"Synthetic guest {self.branch}-{res}", "phone": f"+000 {res:07d}", "email": f"guest{res}@example.invalid"},
                             "notes": "", "occasion": "", "source": self.rng.choice(["staff", "phone"]), "hold": True}, reservation=res)
                    self.ev(slot - lead, "restaurant.reservation_held", reservation=res)
                    self.cmd(slot - lead + 2, "REST_RESERVATION_CONFIRM", {"id": res, "version": 1}, reservation=res)
                    self.ev(slot - lead + 2, "restaurant.reservation_confirmed", reservation=res)
                    u = self.rng.random()
                    if u < 0.06:
                        tc = slot - self.rng.uniform(30, lead - 5)
                        self.cmd(tc, "REST_RESERVATION_CANCEL", {"id": res, "version": 2, "reason": "Synthetic: guest cancelled"}, reservation=res)
                        self.ev(tc, "restaurant.reservation_cancelled", reservation=res)
                    elif u < 0.11:
                        tn = slot + 30
                        self.cmd(tn, "REST_RESERVATION_NO_SHOW", {"id": res, "reason": "Synthetic: did not arrive"}, reservation=res)
                        self.ev(tn, "restaurant.reservation_noshow", reservation=res)
                    else:
                        self.at(slot + self.rng.uniform(-10, 20), self.arrival, "reservation", party, res)
                else:
                    self.at(t, self.arrival, "walk_in", party)
        while self.q and self.ids["session"] < max_sessions:
            t, _, fn, a = heapq.heappop(self.q)
            if t > start + 1440 + 600:
                heapq.heappush(self.q, (t, 0, fn, a))
                break
            fn(t, *a)


def check_invariants(events: list[dict], commands: list[dict]) -> list[str]:
    """Re-derive state machines from events only; return violations (empty = valid)."""
    errs = []
    ev = sorted(events, key=lambda e: (e["branch"], e["t"]))
    table_state: dict = defaultdict(lambda: {"readiness": "ready", "session": None})
    line: dict = defaultdict(list)
    sess: dict = defaultdict(dict)
    res: dict = defaultdict(list)
    wl: dict = defaultdict(list)
    for e in ev:
        b, typ = e["branch"], e["type"]
        if "table" in e:
            ts_ = table_state[(b, e["table"])]
            if typ == "restaurant.table_assigned":
                if ts_["session"] is not None or ts_["readiness"] != "ready":
                    errs.append(f"seat at busy/not-ready table {b}/{e['table']} t={e['t']}")
                ts_["session"] = e["session"]
            elif typ == "restaurant.table_vacated":
                if ts_["session"] != e.get("session"):
                    errs.append(f"vacate mismatch {b}/{e['table']}")
                ts_["session"], ts_["readiness"] = None, "dirty"
            elif typ == "restaurant.table_cleaning":
                if ts_["readiness"] != "dirty" or ts_["session"] is not None:
                    errs.append(f"cleaning from {ts_['readiness']} {b}/{e['table']}")
                ts_["readiness"] = "cleaning"
            elif typ == "restaurant.table_ready":
                if ts_["readiness"] != "cleaning":
                    errs.append(f"ready from {ts_['readiness']} {b}/{e['table']}")
                ts_["readiness"] = "ready"
        if "line" in e:
            line[(b, e["line"])].append(typ)
        if "session" in e:
            sess[(b, e["session"])].setdefault(typ, e["t"])
        if "reservation" in e:
            res[(b, e["reservation"])].append(typ)
        if "waitlist" in e:
            wl[(b, e["waitlist"])].append(typ)
    order = ["restaurant.inventory_reserved", "restaurant.kitchen_accepted", "restaurant.kitchen_preparing", "restaurant.inventory_consumed",
             "restaurant.kitchen_ready", "restaurant.item_collected", "restaurant.item_served"]
    for k, seq in line.items():
        if "restaurant.order_item_cancelled" in seq:
            if any(x in seq for x in order[1:]):
                errs.append(f"cancelled line progressed {k}")
            if "restaurant.inventory_released" not in seq:
                errs.append(f"cancel without release {k}")
        elif seq != order:
            errs.append(f"line order {k}: {seq}")
    served_by_session: dict = defaultdict(float)
    for e in ev:
        if e["type"] == "restaurant.item_served":
            served_by_session[(e["branch"], e["session"])] = max(served_by_session[(e["branch"], e["session"])], e["t"])
    for k, s in sess.items():
        billable = k in served_by_session
        need = ["restaurant.session_opened", "restaurant.order_created"] + (["restaurant.bill_issued", "restaurant.payment_recorded"] if billable else []) \
            + ["restaurant.session_departed", "restaurant.session_closed"]
        present = [x for x in need if x in s]
        if present != need[:len(present)] or any(s[a] > s[b_] for a, b_ in zip(present, present[1:])):
            errs.append(f"session order {k}")
        if not billable and ("restaurant.bill_issued" in s or "restaurant.payment_recorded" in s):
            errs.append(f"bill without billable lines {k}")
        if "restaurant.session_closed" in s and billable and "restaurant.bill_settled" not in s:
            errs.append(f"closed with unsettled bill {k}")
    for k, t in served_by_session.items():
        if "restaurant.session_departed" in sess[k] and sess[k]["restaurant.session_departed"] < t:
            errs.append(f"departed before food served {k}")
        if "restaurant.bill_issued" in sess[k] and sess[k]["restaurant.bill_issued"] < t:
            errs.append(f"billed before all food served {k}")
    allowed_res = [["restaurant.reservation_held", "restaurant.reservation_confirmed", "restaurant.reservation_cancelled"],
                   ["restaurant.reservation_held", "restaurant.reservation_confirmed", "restaurant.reservation_noshow"],
                   ["restaurant.reservation_held", "restaurant.reservation_confirmed", "restaurant.reservation_arrived", "restaurant.reservation_cancelled"],
                   ["restaurant.reservation_held", "restaurant.reservation_confirmed", "restaurant.reservation_arrived", "restaurant.reservation_seated", "restaurant.reservation_completed"],
                   ["restaurant.reservation_held", "restaurant.reservation_confirmed", "restaurant.reservation_arrived", "restaurant.reservation_seated"],
                   ["restaurant.reservation_held", "restaurant.reservation_confirmed"],
                   ["restaurant.reservation_held", "restaurant.reservation_confirmed", "restaurant.reservation_arrived"]]
    for k, seq in res.items():
        if seq not in allowed_res:
            errs.append(f"reservation sequence {k}: {seq}")
    allowed_wl = [["restaurant.waitlist_joined", "restaurant.waitlist_ended"], ["restaurant.waitlist_joined", "restaurant.waitlist_offered", "restaurant.waitlist_accepted"],
                  ["restaurant.waitlist_joined", "restaurant.waitlist_offered", "restaurant.waitlist_declined"], ["restaurant.waitlist_joined"]]
    for k, seq in wl.items():
        if seq not in allowed_wl:
            errs.append(f"waitlist sequence {k}: {seq}")
    return errs


def generate(root, n_sessions: int, seed: int) -> dict:
    import pyarrow as pa
    import pyarrow.parquet as pq
    from pathlib import Path
    from .manifest import sha256_file, write_json
    out = Path(root) / "synthetic" / "ops"
    out.mkdir(parents=True, exist_ok=True)
    events, commands, sessions = [], [], []
    per_branch = n_sessions // 2
    for branch, n_tables in ((1, 14), (2, 20)):
        sim = Sim(seed, branch, n_tables)
        d = 0
        while sim.ids["session"] < per_branch and d < 400:
            sim.day(d, per_branch)
            d += 1
        while sim.q:                           # drain: finish in-flight sessions so every session is complete
            t, _, fn, a = heapq.heappop(sim.q)
            if fn in (sim.arrival, sim.arrival_retry):
                continue                       # no new seatings after the session quota; in-flight sessions finish
            fn(t, *a)
        events += sim.events
        commands += sim.commands
        for s in sim.sessions.values():
            sessions.append({"branch": branch, "session": s["id"], "kind": s["kind"], "party": s["party"], "tables": json.dumps(s["tables"]),
                             "waiter": s["waiter"], "reservation": s["reservation"], "opened_min": round(s["opened"], 2),
                             "departed_min": round(s.get("departed", -1), 2), "closed_min": round(s.get("closed", -1), 2),
                             "lines": len(s["lines"]), "cancelled_lines": sum(l["status"] == "cancelled" for l in s["lines"].values()),
                             "subtotal_minor": s["subtotal_minor"], "duration_min": round(s.get("departed", s["opened"]) - s["opened"], 2),
                             "origin": "synthetic", "generator": GENERATOR, "seed": seed})
    errs = check_invariants(events, commands)
    events.sort(key=lambda e: (e["branch"], e["t"]))
    commands.sort(key=lambda c: (c["branch"], c["t"]))
    pq.write_table(pa.Table.from_pylist([{**e, "origin": "synthetic"} for e in events]), out / "events.parquet")
    pq.write_table(pa.Table.from_pylist(sessions), out / "sessions.parquet")
    with open(out / "commands.jsonl", "w") as f:
        for c in commands:
            f.write(json.dumps(c, sort_keys=True) + "\n")
    with open(out / "sessions.csv", "w") as f:
        keys = list(sessions[0])
        f.write(",".join(keys) + "\n")
        for s in sessions:
            f.write(",".join(json.dumps(s[k]) if isinstance(s[k], str) and "," in s[k] else str(s[k]) for k in keys) + "\n")
    manifest = {"generator": GENERATOR, "seed": seed, "sessions": len(sessions), "events": len(events), "commands": len(commands),
                "event_types": sorted({e["type"] for e in events}), "invariant_violations": len(errs), "violations_sample": errs[:20],
                "files": {p.name: sha256_file(p) for p in sorted(out.iterdir()) if p.suffix in (".parquet", ".jsonl", ".csv")}}
    write_json(out / "manifest.json", manifest)
    return {k: manifest[k] for k in ("sessions", "events", "commands", "invariant_violations", "violations_sample")}
