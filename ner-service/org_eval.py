"""Офлайн-прогон: читает только фиксированный вымышленный корпус ORG."""
import json
import sys
from pathlib import Path

from service import Detector

CORPORA = Path(__file__).resolve().parents[1] / "backend/tools"


def run(control=False):
    detector = Detector()
    corpus = CORPORA / ("ner-org-holdout.json" if control else "ner-org-fixtures.json")
    cases = json.loads(corpus.read_text(encoding="utf-8"))
    return {
        case["id"]: [hit for hit in detector.find(case["source"]) if hit["type"] == "ORG"]
        for case in cases
    }


if __name__ == "__main__":
    args = sys.argv[1:]
    if args not in ([], ["--holdout"]):
        raise SystemExit("Разрешён только параметр --holdout.")
    print(json.dumps(run(control=bool(args))))
