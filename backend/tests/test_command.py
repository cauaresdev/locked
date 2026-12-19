import uuid
from datetime import date, datetime, timedelta, timezone

from conftest import register

from knightfall import command


def today() -> date:
    return datetime.now(timezone.utc).date()  # athletes default to UTC


def make_athlete(client, auth):
    body = {"name": "Bruce", "tier": "full_body", "bodyweight_kg": 95, "cycle_start": today().isoformat()}
    r = client.post("/athletes", json=body, headers=auth)
    assert r.status_code == 201, r.text
    return r.json()


def url(a, path):
    return f"/athletes/{a['id']}/{path}"


def block(day, **kw):
    return {"day": day.isoformat(), "title": "Revisão de matemática", "kind": "study", "minutes": 50, **kw}


# --- pure rules -----------------------------------------------------------------------


def test_credited_minutes_and_completion():
    t = command.BlockTally
    assert command.credited_minutes(t("done", 50, None)) == 50
    assert command.credited_minutes(t("done", 50, 40)) == 40
    assert command.credited_minutes(t("partial", 50, 70)) == 50  # partial never counts past the plan
    assert command.credited_minutes(t("skipped", 50, None)) == 0
    assert command.credited_minutes(t("planned", 50, None)) == 0
    assert command.tally([t("done", 50, None), t("partial", 30, 10), t("skipped", 20, None)]) == (100, 60)
    assert command.completion(100, 60) == 0.6
    assert command.completion(0, 0) is None


def test_checklist_default_and_stored():
    assert command.checklist_of(None) == list(command.DEFAULT_CHECKLIST)
    assert command.checklist_of("[]") == []
    assert command.checklist_of('["A", "B"]') == ["A", "B"]
    assert command.checklist_of("not json") == list(command.DEFAULT_CHECKLIST)


# --- API ---------------------------------------------------------------------------------


def test_empty_day_has_defaults(client, auth):
    a = make_athlete(client, auth)
    r = client.get(url(a, f"command/{today()}"), headers=auth)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["blocks"] == [] and d["fixed"] == [] and d["rules"] == [] and d["priorities"] == []
    assert d["checklist"] == list(command.DEFAULT_CHECKLIST)
    assert d["planned_minutes"] == 0 and d["debrief"] is None


def test_block_upsert_is_idempotent_and_tallies(client, auth):
    a = make_athlete(client, auth)
    bid = str(uuid.uuid4())
    for _ in range(2):  # an offline retry lands on the same row
        r = client.put(url(a, f"command/blocks/{bid}"), json=block(today()), headers=auth)
        assert r.status_code == 200, r.text
    other = str(uuid.uuid4())
    client.put(url(a, f"command/blocks/{other}"), json=block(today(), title="Lista de questões", minutes=30,
                                                            position=1), headers=auth)
    r = client.put(url(a, f"command/blocks/{bid}"),
                   json=block(today(), status="partial", done_minutes=20, miss_reason="Cansaço"), headers=auth)
    assert r.status_code == 200, r.text
    d = client.get(url(a, f"command/{today()}"), headers=auth).json()
    assert [b["id"] for b in d["blocks"]] == [bid, other]
    assert (d["planned_minutes"], d["done_minutes"]) == (80, 20)

    assert client.delete(url(a, f"command/blocks/{other}"), headers=auth).status_code == 204
    assert client.delete(url(a, f"command/blocks/{other}"), headers=auth).status_code == 204  # gone already: fine
    assert len(client.get(url(a, f"command/{today()}"), headers=auth).json()["blocks"]) == 1


def test_block_validation(client, auth):
    a = make_athlete(client, auth)
    bid = str(uuid.uuid4())
    put = lambda body: client.put(url(a, f"command/blocks/{bid}"), json=body, headers=auth)  # noqa: E731
    assert put(block(today(), status="partial")).status_code == 422  # partial without minutes
    assert put(block(today(), miss_reason="x")).status_code == 422  # planned with a reason
    assert put(block(today(), start="25:00")).status_code == 422
    assert put(block(today(), minutes=2)).status_code == 422
    assert put(block(today() + timedelta(days=30))).status_code == 422
    assert put(block(today() - timedelta(days=30))).status_code == 422
    assert put(block(today(), start="14:00")).status_code == 200


def test_block_of_another_athlete_is_refused(client, auth):
    a = make_athlete(client, auth)
    bid = str(uuid.uuid4())
    assert client.put(url(a, f"command/blocks/{bid}"), json=block(today()), headers=auth).status_code == 200
    other = register(client, "dick@wayne.com")
    b = make_athlete(client, other)
    r = client.put(url(b, f"command/blocks/{bid}"), json=block(today()), headers=other)
    assert r.status_code == 422
    client.delete(url(b, f"command/blocks/{bid}"), headers=other)  # does not touch someone else's block
    assert len(client.get(url(a, f"command/{today()}"), headers=auth).json()["blocks"]) == 1
    assert client.get(url(a, f"command/{today()}"), headers=other).status_code == 404


def test_fixed_blocks_by_weekday(client, auth):
    a = make_athlete(client, auth)
    weekday = today().isoweekday()
    other_day = weekday % 7 + 1
    body = [
        {"id": str(uuid.uuid4()), "title": "Aula", "weekdays": [weekday], "start": "08:00", "end": "12:00"},
        {"id": str(uuid.uuid4()), "title": "Estágio", "weekdays": [other_day], "start": "13:00", "end": "17:00"},
    ]
    r = client.put(url(a, "command-fixed-blocks"), json=body, headers=auth)
    assert r.status_code == 200, r.text
    assert len(r.json()) == 2
    d = client.get(url(a, f"command/{today()}"), headers=auth).json()
    assert [f["title"] for f in d["fixed"]] == ["Aula"]
    bad = [{**body[0], "end": "08:00"}]
    assert client.put(url(a, "command-fixed-blocks"), json=bad, headers=auth).status_code == 422
    assert client.put(url(a, "command-fixed-blocks"), json=[], headers=auth).json() == []


def test_rules_keep_their_uses(client, auth):
    a = make_athlete(client, auth)
    r1, r2 = str(uuid.uuid4()), str(uuid.uuid4())
    rules = [{"id": r1, "trigger": "Se o cansaço bater às 15h", "action": "20 min de questões em vez de redes"},
             {"id": r2, "trigger": "Se acordar atrasado", "action": "Cortar o bloco menos importante"}]
    assert client.put(url(a, "command-rules"), json=rules, headers=auth).status_code == 200
    r = client.post(url(a, f"command-rules/{r1}/use"), json={"day": today().isoformat()}, headers=auth)
    assert r.json()["uses"] == 1 and r.json()["last_used_on"] == today().isoformat()
    # Reordered and the second one paused: the first keeps its count.
    rules = [{**rules[1], "active": False}, rules[0]]
    out = client.put(url(a, "command-rules"), json=rules, headers=auth).json()
    assert [x["id"] for x in out] == [r2, r1] and out[1]["uses"] == 1
    d = client.get(url(a, f"command/{today()}"), headers=auth).json()
    assert [x["id"] for x in d["rules"]] == [r1]  # only active rules in the day
    assert client.post(url(a, f"command-rules/{uuid.uuid4()}/use"), json={"day": today().isoformat()},
                       headers=auth).status_code == 404


def test_checklist_can_be_emptied(client, auth):
    a = make_athlete(client, auth)
    r = client.put(url(a, "command-checklist"), json={"items": ["Fone com ruído branco"]}, headers=auth)
    assert r.json() == ["Fone com ruído branco"]
    client.put(url(a, "command-checklist"), json={"items": []}, headers=auth)
    assert client.get(url(a, f"command/{today()}"), headers=auth).json()["checklist"] == []


def test_debrief_feeds_tomorrow_and_history(client, auth):
    a = make_athlete(client, auth)
    day = today() - timedelta(days=1)
    client.put(url(a, f"command/blocks/{uuid.uuid4()}"),
               json=block(day, status="done"), headers=auth)
    client.put(url(a, f"command/blocks/{uuid.uuid4()}"),
               json=block(day, minutes=30, status="skipped", miss_reason="Cansaço"), headers=auth)
    r = client.put(url(a, f"command/{day}/debrief"),
                   json={"note": "Dormi tarde", "priorities": ["Simulado", "Treino", "Redação"]}, headers=auth)
    assert r.status_code == 200, r.text
    assert (r.json()["planned_minutes"], r.json()["done_minutes"]) == (80, 50)
    assert r.json()["completion"] == 0.625
    d = client.get(url(a, f"command/{today()}"), headers=auth).json()
    assert d["priorities"] == ["Simulado", "Treino", "Redação"]
    h = client.get(url(a, f"command-history?until={today()}&days=3"), headers=auth).json()
    assert [x["closed"] for x in h["days"]] == [False, True, False]
    assert h["days"][1]["missed"] == 1
    assert h["reasons"] == [{"reason": "Cansaço", "count": 1}]
    too_many = {"priorities": ["a", "b", "c", "d"]}
    assert client.put(url(a, f"command/{day}/debrief"), json=too_many, headers=auth).status_code == 422


def test_command_data_in_export_and_deletion(client, auth):
    a = make_athlete(client, auth)
    client.put(url(a, f"command/blocks/{uuid.uuid4()}"), json=block(today()), headers=auth)
    client.put(url(a, "command-checklist"), json={"items": ["Água"]}, headers=auth)
    data = client.get("/auth/export", headers=auth).json()
    assert len(data["command_blocks"]) == 1 and len(data["command_settings"]) == 1
    r = client.request("DELETE", "/auth/account", json={"password": "batcave-123"}, headers=auth)
    assert r.status_code == 204
