import json
from pathlib import Path

from natasha import AddrExtractor, MorphVocab

from service import address_findings


def utf16(text, point):
    return len(text[:point].encode("utf-16-le")) // 2


def run():
    corpus = Path(__file__).resolve().parents[1] / "backend/tools/ner-pilot-fixtures.json"
    fixtures = json.loads(corpus.read_text(encoding="utf-8"))
    extractor = AddrExtractor(MorphVocab())
    totals = dict(tp=0, fp=0, fn=0, partial=0)
    cases = []
    for row in fixtures:
        text = row["source"]
        expected = {(e["start"], e["end"]) for e in row["expected"] if e["type"] == "ADDRESS"}
        found = {(utf16(text, h["start"]), utf16(text, h["end"])) for h in address_findings(extractor, text)}
        wrong = found - expected
        partial = sum(any(a < d and c < b for c, d in expected) for a, b in wrong)
        counts = dict(tp=len(found & expected), fp=len(wrong), fn=len(expected - found), partial=partial)
        for key in totals:
            totals[key] += counts[key]
        cases.append(dict(id=row["id"], **counts))
    return dict(**totals, cases=cases)


if __name__ == "__main__":
    print(json.dumps(run(), indent=2))
