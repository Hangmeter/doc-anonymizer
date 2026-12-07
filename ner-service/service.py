import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

from natasha import AddrExtractor, Doc, MorphVocab, NewsEmbedding, NewsNERTagger, Segmenter

MAX_BYTES = 65536
MAX_CODE_POINTS = 10000
NER_TYPES = {"PER", "ORG", "LOC"}
STREET_PARTS = {
    "улица", "проспект", "переулок", "проезд", "шоссе", "площадь",
    "набережная", "бульвар", "тупик", "линия", "аллея", "тракт",
}


def address_findings(extractor, text):
    # Готовый экстрактор читает части адреса; не склеиваем их через слова и границы предложений.
    parts = []
    seen_types = set()

    def finding():
        if seen_types & STREET_PARTS and "дом" in seen_types:
            return {"type": "ADDRESS", "start": parts[0].start, "end": parts[-1].stop, "source": "yargy"}
        return None

    for part in extractor(text):
        kind = part.fact.type
        if parts:
            gap = text[parts[-1].stop:part.start]
            if part.start < parts[-1].stop or gap.strip(" ,\t\r\n") or kind in seen_types or (
                "дом" in seen_types and kind not in {"корпус", "строение", "квартира", "офис"}
            ):
                current = finding()
                if current:
                    yield current
                parts.clear()
                seen_types.clear()
        parts.append(part)
        seen_types.add(kind)
    current = finding()
    if current:
        yield current



class Detector:
    def __init__(self):
        self.segmenter = Segmenter()
        self.tagger = NewsNERTagger(NewsEmbedding())
        self.address = AddrExtractor(MorphVocab())

    def find(self, text, names_only=False):
        doc = Doc(text)
        doc.segment(self.segmenter)
        doc.tag_ner(self.tagger)
        named_entities = [
            {"type": span.type, "start": span.start, "end": span.stop, "source": "natasha"}
            for span in doc.spans
            if span.type in ({'PER', 'LOC'} if names_only else NER_TYPES)
        ]
        addresses = [] if names_only else address_findings(self.address, text)
        return sorted([*named_entities, *addresses],
                      key=lambda hit: (hit['start'], hit['end'], hit['type']))


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(3)
        super().setup()

    def log_message(self, *_args):
        # Не журналируем даже строки некорректных запросов.
        pass

    def reply(self, status, data):
        payload = json.dumps(data, separators=(",", ":")).encode("ascii")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.path != "/health":
            return self.reply(404, {"error": "not_found"})
        self.reply(200, {"status": "ok"})

    def do_POST(self):
        if self.path not in {"/detect", "/detect-names"}:
            return self.reply(404, {"error": "not_found"})
        if self.headers.get_content_type() != "application/json":
            return self.reply(415, {"error": "unsupported_media_type"})
        lengths = self.headers.get_all("Content-Length") or []
        raw_length = lengths[0] if len(lengths) == 1 else ""
        if self.headers.get("Transfer-Encoding") or not raw_length.isascii() or not raw_length.isdecimal():
            return self.reply(400, {"error": "invalid_request"})
        if len(raw_length) > 5 or int(raw_length) > MAX_BYTES:
            return self.reply(413, {"error": "input_too_large"})
        try:
            length = int(raw_length)
            body = self.rfile.read(length)
            if len(body) != length:
                return self.reply(400, {"error": "invalid_request"})
            data = json.loads(body.decode("utf-8"))
            text = data.get("text") if isinstance(data, dict) and data.keys() == {"text"} else None
            if not isinstance(text, str) or not text.strip() or "\x00" in text:
                return self.reply(400, {"error": "invalid_text"})
            text.encode("utf-8")  # Отклоняем одиночные суррогаты из JSON escape.
        except (ValueError, UnicodeError, RecursionError, TimeoutError):
            return self.reply(400, {"error": "invalid_request"})
        if len(text) > MAX_CODE_POINTS:
            return self.reply(413, {"error": "input_too_large"})
        try:
            findings = self.server.detector.find(text, names_only=self.path == "/detect-names")
        except Exception:
            return self.reply(500, {"error": "detection_failed"})
        self.reply(200, {"offsetUnit": "unicode-code-point", "findings": findings})


class Server(HTTPServer):
    def handle_error(self, _request, _address):
        # Клиент мог завершить запрос до ответа. Не выводим тело или traceback.
        pass


def main():
    detector = Detector()
    detector.find("Проверка готовности.")
    with Server(("0.0.0.0", int(os.environ.get("NER_PORT", "8000"))), Handler) as server:
        server.detector = detector
        server.serve_forever()


if __name__ == "__main__":
    main()
