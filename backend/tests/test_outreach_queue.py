"""Tests for Multi-Contact Outreach Queue (CRUD, company cooldown, smart staggering, batch ops)."""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def _seed_company_and_two_contacts(client: AsyncClient):
    comp = await client.post("/api/companies/?check_dup=false", json={
        "name": "Apex Printing GmbH",
        "website": "apex-printing.de",
        "country": "Germany",
    })
    assert comp.status_code == 201
    company_id = comp.json()["id"]

    e1 = await client.post("/api/employees/?check_dup=false", json={
        "company_id": company_id,
        "full_name": "Anna Weber",
        "position": "Purchasing Manager",
        "personal_email": "anna@apex-printing.de",
    })
    e2 = await client.post("/api/employees/?check_dup=false", json={
        "company_id": company_id,
        "full_name": "Max Bauer",
        "position": "Technical Director",
        "personal_email": "max@apex-printing.de",
    })
    assert e1.status_code == 201
    assert e2.status_code == 201
    return company_id, e1.json()["id"], e2.json()["id"]


@pytest.mark.asyncio
async def test_outreach_queue_full_crud_and_company_plan(client: AsyncClient):
    company_id, emp1_id, emp2_id = await _seed_company_and_two_contacts(client)

    now = datetime.now(timezone.utc)
    yesterday = (now - timedelta(days=1)).isoformat()
    in_5_days = (now + timedelta(days=5)).isoformat()

    # 1. Create a "queued" (ready to send) email for contact #1 (due now)
    r1 = await client.post("/api/dev-letters/", json={
        "company_id": company_id,
        "employee_id": emp1_id,
        "recipient_email": "anna@apex-printing.de",
        "subject": "Cost-effective banner media for Apex",
        "content": "Hi Anna, tailored pricing angle for purchasing...",
        "step": 1,
        "language": "en",
        "queue_status": "queued",
        "scheduled_for": yesterday,
        "priority": 1,
        "outreach_angle": "切入点：采购成本与MOQ",
    })
    assert r1.status_code == 201
    item1 = r1.json()
    assert item1["queue_status"] == "queued"
    assert item1["priority"] == 1
    assert item1["outreach_angle"] == "切入点：采购成本与MOQ"

    # 2. Create a "planned" placeholder (empty content) for contact #2 (staggered +5 days)
    r2 = await client.post("/api/dev-letters/", json={
        "company_id": company_id,
        "employee_id": emp2_id,
        "recipient_email": "max@apex-printing.de",
        "subject": "",
        "content": "",
        "step": 1,
        "language": "en",
        "queue_status": "planned",
        "scheduled_for": in_5_days,
        "priority": 2,
        "outreach_angle": "切入点：防火B1证书与耐候参数",
    })
    assert r2.status_code == 201
    item2 = r2.json()
    assert item2["queue_status"] == "planned"
    assert item2["content"] == ""

    # 3. Read & Filter: due_only should return item1 (queued & scheduled <= now), not item2
    due_resp = await client.get("/api/dev-letters/list", params={"due_only": True})
    assert due_resp.status_code == 200
    due_ids = [x["id"] for x in due_resp.json()]
    assert item1["id"] in due_ids
    assert item2["id"] not in due_ids

    # Filter by queue_status=planned & search by outreach_angle
    planned_resp = await client.get(
        "/api/dev-letters/list",
        params={"queue_status": "planned", "search": "防火B1"},
    )
    assert planned_resp.status_code == 200
    planned_items = planned_resp.json()
    assert len(planned_items) == 1
    assert planned_items[0]["id"] == item2["id"]
    assert planned_items[0]["employee_position"] == "Technical Director"

    # 4. Company plan before sending: next_safe_date should be after item2's scheduled_for
    plan_resp = await client.get(f"/api/dev-letters/company-plan/{company_id}")
    assert plan_resp.status_code == 200
    plan = plan_resp.json()
    assert plan["active_queue_count"] == 2
    assert plan["in_cooldown"] is False
    assert plan["replied_colleagues"] == []

    # 5. Update item1 -> mark as sent; mark emp1 as follow_up (replied colleague)
    upd1 = await client.put(f"/api/dev-letters/{item1['id']}", json={"is_sent": True})
    assert upd1.status_code == 200
    assert upd1.json()["is_sent"] is True
    assert upd1.json()["queue_status"] == "sent"

    emp_upd = await client.put(f"/api/employees/{emp1_id}", json={"contact_status": "follow_up"})
    assert emp_upd.status_code == 200

    # 6. Company plan after sending & colleague reply -> cooldown active + replied_colleagues populated
    plan2 = (await client.get(f"/api/dev-letters/company-plan/{company_id}")).json()
    assert plan2["in_cooldown"] is True
    assert plan2["last_employee_name"] == "Anna Weber"
    assert len(plan2["replied_colleagues"]) == 1
    assert "Anna Weber" in plan2["replied_colleagues"][0]

    # Queue list for item2 should now surface both cooldown & replied warnings
    list_after = (await client.get("/api/dev-letters/list", params={"queue_status": "planned"})).json()
    assert len(list_after) == 1
    assert list_after[0]["company_cooldown_warning"] is not None
    assert list_after[0]["company_replied_warning"] is not None

    # 7. Batch update: pause item2 and change priority to 3
    bu = await client.post("/api/dev-letters/batch-update", json={
        "ids": [item2["id"]],
        "queue_status": "paused",
        "priority": 3,
    })
    assert bu.status_code == 200
    assert bu.json()["updated"] == 1

    paused_list = (await client.get("/api/dev-letters/list", params={"queue_status": "paused", "priority": 3})).json()
    assert len(paused_list) == 1
    assert paused_list[0]["id"] == item2["id"]

    # 8. Batch delete item2 & single delete item1
    bd = await client.post("/api/dev-letters/batch-delete", json={"ids": [item2["id"]]})
    assert bd.status_code == 200
    assert bd.json()["deleted"] == 1

    sd = await client.delete(f"/api/dev-letters/{item1['id']}")
    assert sd.status_code == 204
