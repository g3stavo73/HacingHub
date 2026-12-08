"""
HacingHub AI worker.

Deterministic evaluation, tokenisation estimates, tabular analytics and a
best-effort sandboxed Python runner. It never calls an external model; every
number returned is computed locally from the supplied text or data.
"""

from __future__ import annotations

import io
import math
import os
import re
import resource
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
from collections import Counter
from contextlib import redirect_stderr, redirect_stdout
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

VERSION = "0.6.5"
WORD_RE = re.compile(r"[\w'-]+", re.UNICODE)
SENTENCE_RE = re.compile(r"[.!?]+(?:\s|$)")
CODE_BLOCK_RE = re.compile(r"```")
HEADING_RE = re.compile(r"^\s{0,3}#{1,6}\s", re.MULTILINE)
BULLET_RE = re.compile(r"^\s{0,3}[-*+]\s", re.MULTILINE)

app = FastAPI(title="HacingHub AI Worker", version=VERSION)


class ResponseItem(BaseModel):
    id: str = Field(min_length=1, max_length=120)
    label: str = Field(default="", max_length=200)
    content: str = Field(max_length=200_000)
    latencyMs: float | None = None
    outputTokens: int | None = None


class EvaluateRequest(BaseModel):
    prompt: str = Field(default="", max_length=100_000)
    responses: list[ResponseItem] = Field(min_length=1, max_length=12)


class PythonRequest(BaseModel):
    code: str = Field(min_length=1, max_length=20_000)
    timeoutMs: int = Field(default=5000, ge=1000, le=10_000)


class AnalyzeRequest(BaseModel):
    rows: list[dict[str, Any]] = Field(min_length=1, max_length=5000)
    operation: str = Field(pattern="^(describe|correlation|groupby|aggregate)$")
    column: str | None = None
    groupBy: str | None = None
    metric: str | None = None


class TokenizeRequest(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=200)


def words(text: str) -> list[str]:
    return WORD_RE.findall(text)


def sentences(text: str) -> list[str]:
    parts = [part.strip() for part in SENTENCE_RE.split(text) if part.strip()]
    return parts or ([text.strip()] if text.strip() else [])


def syllables(word: str) -> int:
    lowered = re.sub(r"[^a-z]", "", word.lower())
    if not lowered:
        return 0
    groups = re.findall(r"[aeiouy]+", lowered)
    count = len(groups)
    if lowered.endswith("e") and count > 1:
        count -= 1
    return max(1, count)


def flesch_reading_ease(text: str) -> float:
    ws = words(text)
    ss = sentences(text)
    if not ws or not ss:
        return 0.0
    total_syllables = sum(syllables(word) for word in ws)
    score = 206.835 - 1.015 * (len(ws) / len(ss)) - 84.6 * (total_syllables / len(ws))
    return round(score, 2)


def token_estimate(text: str) -> int:
    return max(1, math.ceil(len(text) / 4)) if text else 0


def metric(key: str, label: str, value: float, unit: str, higher_is_better: bool) -> dict[str, Any]:
    return {
        "key": key,
        "label": label,
        "value": value,
        "unit": unit,
        "higherIsBetter": higher_is_better,
    }


def evaluate_one(prompt: str, item: ResponseItem) -> dict[str, Any]:
    content = item.content
    ws = words(content)
    ss = sentences(content)
    unique = {w.lower() for w in ws}
    prompt_words = {w.lower() for w in words(prompt)}
    content_words = {w.lower() for w in ws}
    overlap = (
        len(prompt_words & content_words) / len(prompt_words) if prompt_words else 0.0
    )
    tokens = item.outputTokens if item.outputTokens is not None else token_estimate(content)
    latency = item.latencyMs
    tokens_per_second = (
        round(tokens / (latency / 1000.0), 2) if latency and latency > 0 and tokens else 0.0
    )
    metrics = [
        metric("characters", "Characters", len(content), "chars", True),
        metric("words", "Words", len(ws), "words", True),
        metric("sentences", "Sentences", len(ss), "sentences", True),
        metric(
            "lexicalDiversity",
            "Lexical diversity",
            round(len(unique) / len(ws), 4) if ws else 0.0,
            "ratio",
            True,
        ),
        metric(
            "avgWordLength",
            "Average word length",
            round(sum(len(w) for w in ws) / len(ws), 2) if ws else 0.0,
            "chars",
            False,
        ),
        metric("fleschReadingEase", "Flesch reading ease", flesch_reading_ease(content), "score", True),
        metric("codeBlocks", "Code blocks", len(CODE_BLOCK_RE.findall(content)) // 2, "blocks", True),
        metric("headings", "Headings", len(HEADING_RE.findall(content)), "headings", True),
        metric("bulletLines", "Bullet lines", len(BULLET_RE.findall(content)), "lines", True),
        metric(
            "promptOverlap",
            "Prompt term overlap",
            round(overlap, 4),
            "ratio",
            True,
        ),
        metric("outputTokens", "Output tokens", tokens, "tokens", True),
        metric("latencyMs", "Measured latency", round(latency or 0.0, 2), "ms", False),
        metric("tokensPerSecond", "Output tokens per second", tokens_per_second, "tokens/s", True),
    ]
    summary_parts = [
        f"{len(ws)} words across {len(ss)} sentences",
        f"lexical diversity {metrics[3]['value']}",
        f"Flesch reading ease {metrics[5]['value']}",
    ]
    if latency:
        summary_parts.append(f"measured latency {round(latency, 2)} ms")
    if tokens_per_second:
        summary_parts.append(f"{tokens_per_second} output tokens/s")
    return {
        "id": item.id,
        "metrics": metrics,
        "summary": "; ".join(summary_parts) + ".",
    }


def tfidf_vectors(texts: list[str]) -> tuple[list[dict[str, float]], list[str]]:
    tokenised = [[w.lower() for w in words(t)] for t in texts]
    document_frequency: Counter[str] = Counter()
    for tokens in tokenised:
        document_frequency.update(set(tokens))
    total = len(texts)
    vectors: list[dict[str, float]] = []
    vocabulary = sorted(document_frequency)
    for tokens in tokenised:
        counts = Counter(tokens)
        length = max(1, len(tokens))
        vector: dict[str, float] = {}
        for term, count in counts.items():
            idf = math.log((1 + total) / (1 + document_frequency[term])) + 1.0
            vector[term] = (count / length) * idf
        vectors.append(vector)
    return vectors, vocabulary


def cosine(a: dict[str, float], b: dict[str, float]) -> float:
    dot = sum(value * b.get(term, 0.0) for term, value in a.items())
    norm_a = math.sqrt(sum(value * value for value in a.values()))
    norm_b = math.sqrt(sum(value * value for value in b.values()))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return round(dot / (norm_a * norm_b), 4)


def jaccard(a: str, b: str) -> float:
    set_a = {w.lower() for w in words(a)}
    set_b = {w.lower() for w in words(b)}
    if not set_a and not set_b:
        return 1.0
    union = set_a | set_b
    return round(len(set_a & set_b) / len(union), 4) if union else 0.0


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "version": VERSION,
        "python": sys.version.split()[0],
        "capabilities": ["evaluate", "tokenize", "analyze", "python-sandbox"],
    }


@app.post("/evaluate")
def evaluate(request: EvaluateRequest) -> dict[str, Any]:
    responses = [evaluate_one(request.prompt, item) for item in request.responses]
    vectors, _ = tfidf_vectors([item.content for item in request.responses])
    pairwise: list[dict[str, Any]] = []
    for i in range(len(request.responses)):
        for j in range(i + 1, len(request.responses)):
            pairwise.append(
                {
                    "a": request.responses[i].id,
                    "b": request.responses[j].id,
                    "cosine": cosine(vectors[i], vectors[j]),
                    "jaccard": jaccard(
                        request.responses[i].content, request.responses[j].content
                    ),
                }
            )
    return {
        "evaluator": "deterministic-metrics-v1",
        "note": "All metrics are computed locally from the supplied text; no model judge is used.",
        "responses": responses,
        "pairwise": pairwise,
    }


@app.post("/tokenize")
def tokenize(request: TokenizeRequest) -> dict[str, Any]:
    return {
        "tokens": [token_estimate(text) for text in request.texts],
        "method": "approximate characters/4",
        "exact": False,
    }


def numeric_column(rows: list[dict[str, Any]], column: str) -> list[float]:
    values: list[float] = []
    for row in rows:
        value = row.get(column)
        if isinstance(value, bool):
            continue
        if isinstance(value, (int, float)) and math.isfinite(float(value)):
            values.append(float(value))
        elif isinstance(value, str):
            try:
                parsed = float(value)
                if math.isfinite(parsed):
                    values.append(parsed)
            except ValueError:
                continue
    return values


def describe(rows: list[dict[str, Any]]) -> dict[str, Any]:
    columns = sorted({key for row in rows for key in row})
    output: dict[str, Any] = {"rowCount": len(rows), "columns": {}}
    for column in columns:
        numeric = numeric_column(rows, column)
        non_null = [row.get(column) for row in rows if row.get(column) is not None]
        entry: dict[str, Any] = {
            "nonNull": len(non_null),
            "nulls": len(rows) - len(non_null),
        }
        if numeric:
            entry.update(
                {
                    "type": "numeric",
                    "count": len(numeric),
                    "mean": round(statistics.fmean(numeric), 6),
                    "median": round(statistics.median(numeric), 6),
                    "min": round(min(numeric), 6),
                    "max": round(max(numeric), 6),
                    "stdev": round(statistics.stdev(numeric), 6) if len(numeric) > 1 else 0.0,
                }
            )
        else:
            counter = Counter(str(value) for value in non_null)
            entry.update(
                {
                    "type": "categorical",
                    "unique": len(counter),
                    "top": counter.most_common(5),
                }
            )
        output["columns"][column] = entry
    return output


def pearson(xs: list[float], ys: list[float]) -> float:
    if len(xs) < 2 or len(xs) != len(ys):
        return 0.0
    mean_x = statistics.fmean(xs)
    mean_y = statistics.fmean(ys)
    numerator = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys))
    denominator = math.sqrt(
        sum((x - mean_x) ** 2 for x in xs) * sum((y - mean_y) ** 2 for y in ys)
    )
    if denominator == 0:
        return 0.0
    return round(numerator / denominator, 4)


def correlation(rows: list[dict[str, Any]]) -> dict[str, Any]:
    columns = sorted({key for row in rows for key in row})
    numeric = [column for column in columns if numeric_column(rows, column)]
    matrix: dict[str, dict[str, float]] = {}
    for left in numeric:
        matrix[left] = {}
        for right in numeric:
            pairs = [
                (row.get(left), row.get(right))
                for row in rows
                if isinstance(row.get(left), (int, float))
                and isinstance(row.get(right), (int, float))
                and not isinstance(row.get(left), bool)
                and not isinstance(row.get(right), bool)
            ]
            xs = [float(pair[0]) for pair in pairs]
            ys = [float(pair[1]) for pair in pairs]
            matrix[left][right] = pearson(xs, ys)
    return {"columns": numeric, "pearson": matrix, "rowCount": len(rows)}


def groupby(rows: list[dict[str, Any]], group_by: str, metric_column: str) -> dict[str, Any]:
    groups: dict[str, list[float]] = {}
    for row in rows:
        key = str(row.get(group_by, "null"))
        value = row.get(metric_column)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            groups.setdefault(key, []).append(float(value))
    result = {}
    for key, values in sorted(groups.items()):
        result[key] = {
            "count": len(values),
            "mean": round(statistics.fmean(values), 6),
            "sum": round(sum(values), 6),
            "min": round(min(values), 6),
            "max": round(max(values), 6),
            "median": round(statistics.median(values), 6),
        }
    return {"groupBy": group_by, "metric": metric_column, "groups": result}


def aggregate(rows: list[dict[str, Any]], column: str, operation: str) -> dict[str, Any]:
    values = numeric_column(rows, column)
    if not values:
        return {"column": column, "operation": operation, "count": 0, "value": None}
    operations = {
        "mean": statistics.fmean,
        "sum": sum,
        "min": min,
        "max": max,
        "median": statistics.median,
        "count": len,
    }
    fn = operations.get(operation)
    if not fn:
        raise HTTPException(status_code=400, detail=f"Unknown aggregate operation: {operation}")
    return {
        "column": column,
        "operation": operation,
        "count": len(values),
        "value": round(float(fn(values)), 6),
    }


@app.post("/tools/analyze")
def analyze(request: AnalyzeRequest) -> dict[str, Any]:
    if request.operation == "describe":
        result = describe(request.rows)
    elif request.operation == "correlation":
        result = correlation(request.rows)
    elif request.operation == "groupby":
        if not request.groupBy or not request.metric:
            raise HTTPException(status_code=400, detail="groupby requires groupBy and metric")
        result = groupby(request.rows, request.groupBy, request.metric)
    else:
        if not request.column:
            raise HTTPException(status_code=400, detail="aggregate requires column")
        result = aggregate(request.rows, request.column, request.metric or "mean")
    return {"ok": True, "result": result}


SANDBOX_WRAPPER = r"""
import builtins
import os
import runpy
import socket
import subprocess
import sys

class SandboxViolation(RuntimeError):
    pass

def _blocked(*args, **kwargs):
    raise SandboxViolation("network and process spawning are disabled in the sandbox")

socket.socket = _blocked
socket.create_connection = _blocked
socket.getaddrinfo = _blocked
socket.gethostbyname = _blocked
subprocess.Popen = _blocked
subprocess.run = _blocked
subprocess.call = _blocked
subprocess.check_output = _blocked
os.system = _blocked
os.popen = _blocked
for name in ("execv", "execve", "execvp", "execvpe", "spawnv", "spawnve", "posix_spawn"):
    if hasattr(os, name):
        setattr(os, name, _blocked)

sys.argv = ["main.py"]
runpy.run_path("main.py", run_name="__main__")
"""


def limit_resources(cpu_seconds: int) -> None:
    resource.setrlimit(resource.RLIMIT_CPU, (cpu_seconds, cpu_seconds))
    memory = 256 * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
    resource.setrlimit(resource.RLIMIT_FSIZE, (1024 * 1024, 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_NOFILE, (32, 32))


@app.post("/tools/python")
def run_python(request: PythonRequest) -> dict[str, Any]:
    timeout_seconds = max(1, min(10, request.timeoutMs // 1000))
    tempdir = tempfile.mkdtemp(prefix="hacinghub-py-")
    started = time.perf_counter()
    try:
        with open(os.path.join(tempdir, "main.py"), "w", encoding="utf-8") as handle:
            handle.write(request.code)
        with open(os.path.join(tempdir, "sandbox.py"), "w", encoding="utf-8") as handle:
            handle.write(SANDBOX_WRAPPER)
        env = {
            "PATH": "/usr/local/bin:/usr/bin:/bin",
            "HOME": tempdir,
            "LANG": "C.UTF-8",
            "PYTHONIOENCODING": "utf-8",
            "PYTHONNOUSERSITE": "1",
        }
        try:
            completed = subprocess.run(
                [sys.executable, "-I", "-B", "sandbox.py"],
                cwd=tempdir,
                env=env,
                capture_output=True,
                text=True,
                timeout=request.timeoutMs / 1000.0,
                preexec_fn=lambda: limit_resources(timeout_seconds),
                check=False,
            )
            stdout = completed.stdout[-20_000:]
            stderr = completed.stderr[-20_000:]
            exit_code = completed.returncode
            timed_out = False
        except subprocess.TimeoutExpired as expired:
            stdout = (expired.stdout or b"").decode("utf-8", "replace")[-20_000:] if isinstance(expired.stdout, bytes) else (expired.stdout or "")[-20_000:]
            stderr = (expired.stderr or b"").decode("utf-8", "replace")[-20_000:] if isinstance(expired.stderr, bytes) else (expired.stderr or "")[-20_000:]
            exit_code = -1
            timed_out = True
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        return {
            "ok": exit_code == 0 and not timed_out,
            "stdout": stdout,
            "stderr": stderr,
            "exitCode": exit_code,
            "durationMs": duration_ms,
            "timedOut": timed_out,
            "isolation": "subprocess + rlimits + socket/subprocess blocking (best effort)",
        }
    finally:
        shutil.rmtree(tempdir, ignore_errors=True)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        app,
        host=os.environ.get("AI_WORKER_HOST", "127.0.0.1"),
        port=int(os.environ.get("AI_WORKER_PORT", "12100")),
        log_level=os.environ.get("AI_WORKER_LOG_LEVEL", "info"),
    )
