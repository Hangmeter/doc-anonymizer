"""Офлайн-прогон: читает только фиксированный вымышленный корпус ORG."""
import json
from pathlib import Path

from service import Detector

CORPUS = Path(__file__).resolve().parents[1] / "backend/tools/ner-org-fixtures.json"


def run():
    detector = Detector()
    cases = json.loads(CORPUS.read_text(encoding="utf-8"))
    return {
        case["id"]: [hit for hit in detector.find(case["source"]) if hit["type"] == "ORG"]
        for case in cases
    }


if __name__ == "__main__":
    print(json.dumps(run()))
