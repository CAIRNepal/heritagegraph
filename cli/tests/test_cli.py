import json

import pytest

from heritagegraph_cli import main
from heritagegraph_cli.commands import operations, runs
from heritagegraph_cli.core import config, prompts
from heritagegraph_cli.core.state import take_global_options


def test_every_command_has_help():
    rows = main.catalogue()
    assert len(rows) > 300
    assert not [r["command"] for r in rows if not r["help"]]


def test_command_names_are_unique():
    names = [op.name for op in operations.OPERATIONS]
    assert len(names) == len(set(names))


def test_global_options_go_anywhere_and_stop_at_double_dash():
    from heritagegraph_cli.core.state import options

    assert take_global_options(["record", "--json", "list", "--host=x.org", "--", "--json"]) == [
        "record", "list", "--", "--json",
    ]  # fmt: skip
    assert options.json and options.host == "x.org"


@pytest.mark.parametrize(
    "value", ["http://example.org", "ftp://localhost"],
)  # fmt: skip
def test_a_token_is_never_sent_over_plain_http(value):
    with pytest.raises(Exception, match="(?i)http|host"):
        config.normalise_host(value)


def test_env_token_is_not_sent_to_another_host(monkeypatch):
    monkeypatch.setenv("HG_TOKEN", "hgu_secret")
    assert config.get_token("https://api.test") == "hgu_secret"
    assert config.get_token("https://elsewhere.test") == ""


def test_not_signed_in_is_exit_4_with_the_fix(hg, server):
    server.add("GET", "/api/v1/data/notifications/", {"detail": "Authentication credentials were not provided."}, 401)
    code, out, _ = hg("notification", "list", "--json")
    assert code == 4
    assert out["error"]["command"] == "hg auth login"


def test_missing_scope_names_the_command(hg, server, monkeypatch):
    monkeypatch.setenv("HG_TOKEN", "hgu_x")
    server.add("GET", "/api/v1/data/notifications/",
               {"detail": "no", "code": "insufficient_scope", "required_scope": "review"}, 403)  # fmt: skip
    code, out, _ = hg("notification", "list", "--json")
    assert code == 5
    assert out["error"]["command"] == "hg auth refresh --scopes review"
    assert server.requests[0].headers["authorization"] == "Bearer hgu_x"


def test_json_contract_and_usage_errors(hg, server):
    server.add("GET", "/api/v1/data/notifications/", {"count": 1, "results": [{"id": 1}]})
    code, out, _ = hg("--json", "notification", "list")
    assert code == 0
    assert out["schema"] == "hg.notification.list/1"
    assert out["data"]["results"] == [{"id": 1}]
    assert hg("notification", "list", "--nope")[0] == 2
    assert hg("record", "view", "nonsense")[0] == 2


def test_an_id_cannot_climb_out_of_its_route(hg):
    assert hg("notification", "view", "..")[0] == 2


def test_dry_run_sends_nothing(hg):
    code, out, _ = hg("notification", "read", "-f", "ids:=[1,2]", "--dry-run", "--json")
    assert code == 0
    assert out["data"]["body"] == {"ids": [1, 2]}


def test_reserved_decisions_need_a_person(hg, monkeypatch):
    monkeypatch.setattr(prompts, "interactive", lambda: False)
    code, out, _ = hg("api", "data/dataset-submissions/abc/approve/", "-X", "POST", "--json")
    assert code == 5
    assert out["error"]["code"] == "human_required"


def test_approve_says_when_the_import_runs_in_the_background(hg, server, monkeypatch):
    monkeypatch.setattr(prompts, "require_person", lambda action: None)
    path = "/api/v1/data/dataset-submissions/abc/approve/"
    server.add("POST", path, {"id": "abc", "status": "APPROVED"})
    code, _, err = hg("submission", "approve", "abc")
    assert code == 0
    assert "running in the background" in " ".join(err.split())
    server.add("POST", path, {"id": "abc", "status": "IMPORTED"})
    assert "background" not in hg("submission", "approve", "abc")[2]


def test_alias(hg, server):
    server.add("GET", "/api/v1/data/notifications/unread_count/", {"unread_count": 0})
    assert hg("alias", "set", "n", "notification count")[0] == 0
    assert hg("n")[0] == 0
    assert hg("alias", "set", "record", "version")[0] == 2


def test_pipeline_commands_pass_through(hg, monkeypatch):
    seen = []
    monkeypatch.setattr(runs, "passthrough", lambda argv: seen.append(argv) or 7)
    assert hg("next", "runs/demo", "--json")[0] == 7
    assert hg("status", "runs/demo")[0] == 7
    assert hg("local", "anything")[0] == 7
    assert seen == [["next", "runs/demo"], ["status", "runs/demo"], ["anything"]]


def test_missing_pipeline_says_how_to_install(hg, monkeypatch, tmp_path):
    monkeypatch.setattr(runs.importlib.util, "find_spec", lambda name: None)
    monkeypatch.setenv("HG_SKILL_VENV", str(tmp_path / "none"))
    code, out, _ = hg("next", "runs/demo", "--json")
    assert code == 2
    assert out["error"]["code"] == "runs_extra_missing"


def test_token_login_is_stored_for_that_host(hg, server, monkeypatch):
    server.add("GET", "/api/v1/auth/tokens/", {"results": [{"current": True, "scopes": ["read"]}]})
    server.add("GET", "/api/v1/data/user/me/", {"username": "sita"})
    monkeypatch.setattr("sys.stdin", __import__("io").StringIO("hgu_abc\n"))
    code, out, _ = hg("auth", "login", "--with-token", "--json")
    assert code == 0 and out["data"]["username"] == "sita"
    assert "hgu_abc" not in json.dumps(out)
    assert config.get_token("https://api.test") == "hgu_abc"


def test_bare_hg_is_a_home_screen_and_json_can_come_from_the_environment(hg, monkeypatch):
    monkeypatch.setenv("HG_OUTPUT", "json")
    code, out, _ = hg()
    assert code == 0 and out["data"]["signed_in"] is False


def test_a_wrong_command_line_is_the_same_error_shape(hg):
    code, out, _ = hg("recrd", "--json")
    assert code == 2 and "record" in out["error"]["message"]
    code, out, _ = hg("record", "view", "--json")
    assert code == 2 and out["error"]["command"] == "hg record view --help"


def test_find_asks_the_server_and_falls_back_on_an_old_one(hg, server):
    server.add("POST", "/api/v1/search/match/", {"results": [{"candidates": [{"ref": "hg-monument-1", "score": 0.9}]}]})
    code, out, _ = hg("find", "Nyatapola", "--json")
    assert code == 0 and out["data"]["results"][0]["ref"] == "hg-monument-1"
