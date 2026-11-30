from app.config import Settings


def test_mcp_hosts_include_render_hostname():
    s = Settings(mcp_allowed_hosts="localhost, example.com", render_external_hostname="brokerdesk.onrender.com")
    assert s.mcp_hosts == ["localhost", "example.com", "brokerdesk.onrender.com"]


def test_mcp_hosts_without_render():
    s = Settings(mcp_allowed_hosts="localhost,127.0.0.1", render_external_hostname="")
    assert s.mcp_hosts == ["localhost", "127.0.0.1"]
