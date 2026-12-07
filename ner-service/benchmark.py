import json
import platform
import resource
from pathlib import Path
from time import perf_counter_ns

from service import Detector

CORPUS = Path(__file__).resolve().parents[1] / "backend/tools/ner-pilot-fixtures.json"


def run():
    cases = json.loads(CORPUS.read_text(encoding="utf-8"))
    startup = perf_counter_ns()
    detector = Detector()
    detector.find("Проверка готовности.")
    init_ms = (perf_counter_ns() - startup) / 1e6
    results = {}
    timings = []
    for _ in range(5):
        for case in cases:
            started = perf_counter_ns()
            results[case["id"]] = detector.find(case["source"])
            timings.append((perf_counter_ns() - started) / 1e6)
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    timings.sort()
    return {
        "python": platform.python_version(),
        "platform": platform.system() + " " + platform.machine(),
        "startupMs": round(init_ms, 2),
        "peakRssMiB": round(rss / (1024 ** 2 if platform.system() == "Darwin" else 1024), 2),
        "requests": len(timings),
        "latencyMs": {"p50": round(timings[(len(timings) - 1) * 50 // 100], 2),
                      "p95": round(timings[(len(timings) - 1) * 95 // 100], 2)},
        "inputBytes": {"min": min(len(c["source"].encode("utf-8")) for c in cases),
                       "max": max(len(c["source"].encode("utf-8")) for c in cases)},
        "byId": results,
    }


if __name__ == "__main__":
    print(json.dumps(run()))
