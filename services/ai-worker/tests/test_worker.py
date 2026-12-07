from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert "evaluate" in body["capabilities"]


def test_tokenize_is_labelled_approximate():
    response = client.post("/tokenize", json={"texts": ["hello world", ""]})
    assert response.status_code == 200
    body = response.json()
    assert body["exact"] is False
    assert body["tokens"][0] == 3
    assert body["tokens"][1] == 0


def test_evaluate_returns_measured_metrics_and_pairwise_similarity():
    payload = {
        "prompt": "Explain server sent events",
        "responses": [
            {
                "id": "a",
                "label": "A",
                "content": "Server sent events stream text. " * 4,
                "latencyMs": 1200,
                "outputTokens": 40,
            },
            {
                "id": "b",
                "label": "B",
                "content": "Server sent events stream text. " * 4,
                "latencyMs": 800,
                "outputTokens": 30,
            },
        ],
    }
    response = client.post("/evaluate", json=payload)
    assert response.status_code == 200
    body = response.json()
    assert body["evaluator"] == "deterministic-metrics-v1"
    metrics = {m["key"]: m for m in body["responses"][0]["metrics"]}
    assert metrics["words"]["value"] > 0
    assert metrics["latencyMs"]["value"] == 1200
    assert metrics["tokensPerSecond"]["value"] > 0
    assert body["pairwise"][0]["cosine"] == 1.0
    assert body["pairwise"][0]["jaccard"] == 1.0


def test_describe_and_correlation():
    rows = [
        {"x": 1, "y": 2, "group": "a"},
        {"x": 2, "y": 4, "group": "a"},
        {"x": 3, "y": 6, "group": "b"},
    ]
    described = client.post("/tools/analyze", json={"rows": rows, "operation": "describe"})
    assert described.status_code == 200
    columns = described.json()["result"]["columns"]
    assert columns["x"]["mean"] == 2.0
    assert columns["group"]["type"] == "categorical"

    correlated = client.post("/tools/analyze", json={"rows": rows, "operation": "correlation"})
    assert correlated.status_code == 200
    assert correlated.json()["result"]["pearson"]["x"]["y"] == 1.0

    grouped = client.post(
        "/tools/analyze",
        json={"rows": rows, "operation": "groupby", "groupBy": "group", "metric": "x"},
    )
    assert grouped.status_code == 200
    assert grouped.json()["result"]["groups"]["a"]["sum"] == 3.0


def test_python_sandbox_runs_code():
    response = client.post("/tools/python", json={"code": "print(6 * 7)", "timeoutMs": 3000})
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["stdout"].strip() == "42"


def test_python_sandbox_blocks_network():
    response = client.post(
        "/tools/python",
        json={"code": "import socket\nsocket.socket()\n", "timeoutMs": 3000},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is False
    assert "SandboxViolation" in body["stderr"]


def test_python_sandbox_times_out():
    response = client.post(
        "/tools/python",
        json={"code": "while True:\n    pass\n", "timeoutMs": 1000},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["timedOut"] is True or body["exitCode"] != 0
