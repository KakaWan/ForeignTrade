"""Tests for API endpoints using FastAPI TestClient."""

import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


class TestHealthCheck:
    @pytest.mark.asyncio
    async def test_health(self, client):
        resp = await client.get("/api/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"


class TestCompanyAPI:
    @pytest.mark.asyncio
    async def test_create_company(self, client):
        resp = await client.post("/api/companies/?check_dup=false", json={
            "name": "Test Corp",
            "website": "test.com",
            "country": "USA",
        })
        assert resp.status_code == 201
        data = resp.json()
        assert data["name"] == "Test Corp"
        assert data["domain"] == "test.com"

    @pytest.mark.asyncio
    async def test_list_companies(self, client):
        resp = await client.get("/api/companies/")
        assert resp.status_code == 200
        data = resp.json()
        assert "items" in data
        assert "total" in data

    @pytest.mark.asyncio
    async def test_company_not_found(self, client):
        resp = await client.get("/api/companies/99999")
        assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_batch_update_size_and_countries(self, client):
        c1 = (await client.post("/api/companies/?check_dup=false", json={"name": "Batch Co 1", "priority": 3})).json()
        c2 = (await client.post("/api/companies/?check_dup=false", json={"name": "Batch Co 2", "priority": 1})).json()

        resp = await client.post("/api/companies/batch/update", json={
            "ids": [c1["id"], c2["id"]],
            "company_size": "51-200人",
            "countries": "德国, 法国",
        })
        assert resp.status_code == 200
        assert resp.json()["updated"] == 2

        g1 = (await client.get(f"/api/companies/{c1['id']}")).json()
        g2 = (await client.get(f"/api/companies/{c2['id']}")).json()
        assert g1["company_size"] == "51-200人"
        assert g1["country"] == "德国"
        assert g1["countries"] == "德国, 法国"
        assert g1["priority"] == 3  # untouched field preserved
        assert g2["company_size"] == "51-200人"
        assert g2["country"] == "德国"
        assert g2["priority"] == 1


class TestEmployeeAPI:
    @pytest.mark.asyncio
    async def test_create_employee(self, client):
        # First create a company
        comp = await client.post("/api/companies/?check_dup=false", json={"name": "Emp Corp"})
        company_id = comp.json()["id"]

        resp = await client.post("/api/employees/?check_dup=false", json={
            "company_id": company_id,
            "full_name": "John Smith",
            "position": "CEO",
        })
        assert resp.status_code == 201
        data = resp.json()
        assert data["full_name"] == "John Smith"

    @pytest.mark.asyncio
    async def test_employee_not_found(self, client):
        resp = await client.get("/api/employees/99999")
        assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_employee_update_personal_email_replaces_without_duplicate(self, client):
        comp = await client.post("/api/companies/?check_dup=false", json={"name": "Sync Corp"})
        company_id = comp.json()["id"]

        created = await client.post("/api/employees/?check_dup=false", json={
            "company_id": company_id,
            "full_name": "Alice Old",
            "personal_email": "old@sync.com",
        })
        assert created.status_code == 201
        emp = created.json()
        assert len(emp["emails"]) == 1
        assert emp["emails"][0]["email"] == "old@sync.com"

        # Update personal_email and full_name -> old email must be replaced, not duplicated; first/last name synced
        updated = await client.put(f"/api/employees/{emp['id']}", json={
            "full_name": "Bob New",
            "personal_email": "new@sync.com",
        })
        assert updated.status_code == 200
        emp2 = updated.json()
        assert emp2["first_name"] == "Bob"
        assert emp2["last_name"] == "New"
        assert emp2["personal_email"] == "new@sync.com"
        assert len(emp2["emails"]) == 1
        assert emp2["emails"][0]["email"] == "new@sync.com"

        # Delete the email record -> personal_email on Employee should also be cleared
        email_id = emp2["emails"][0]["id"]
        del_resp = await client.delete(f"/api/emails/{email_id}")
        assert del_resp.status_code == 204

        fetched = (await client.get(f"/api/employees/{emp['id']}")).json()
        assert fetched["personal_email"] is None
        assert fetched["emails"] == []
