import unittest

from natasha import AddrExtractor, MorphVocab

from address_eval import run
from service import address_findings


class AddressSearchTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.extractor = AddrExtractor(MorphVocab())

    def test_addresses_and_false_matches(self):
        text = "🚀 г. Ветроплеск, пр-т Фонарный, д. 6; г. Снегоречье, ул. Вымышленная, д. 12."
        found = list(address_findings(self.extractor, text))
        self.assertEqual([text[h["start"]:h["end"]] for h in found], [
            "г. Ветроплеск, пр-т Фонарный, д. 6",
            "г. Снегоречье, ул. Вымышленная, д. 12",
        ])
        for text in ["Место: г. Тихолесье.", "Улица: ул. Фонарная.", "Кв. III — отчётный период.",
                     "В г. Ветроплеске выписали договор. д. 6, кв. 2."]:
            self.assertEqual(list(address_findings(self.extractor, text)), [])

    def test_report(self):
        r = run()
        self.assertEqual([r["tp"], r["fp"], r["fn"], r["partial"]], [1, 2, 2, 2])


if __name__ == "__main__":
    unittest.main()
