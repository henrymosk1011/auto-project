import os
import tempfile

# Point the app at a throwaway database before anything imports it
_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp.name}"
os.environ["SECRET_KEY"] = "test-secret-key-that-is-long-enough-for-hs256"
os.environ["ANTHROPIC_API_KEY"] = ""
os.environ["MCP_ALLOWED_HOSTS"] = "localhost,testserver"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


def register(client, email: str, org: str = "Test Brokers") -> dict:
    r = client.post("/api/auth/register", json={"org_name": org, "full_name": "Test User", "email": email, "password": "correct-horse-battery"})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}
