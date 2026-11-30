"""Catalogue integrity tests for ACWA // DLL FORGE."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from forge_codegen import Generator  # noqa: E402
from forge_meta import BLOCK_MAP, BLOCKS, CATEGORIES, EXAMPLES  # noqa: E402


class CatalogueTests(unittest.TestCase):
    def test_block_keys_are_unique(self):
        self.assertEqual(len(BLOCKS), len(BLOCK_MAP))
        self.assertEqual(len({block["key"] for block in BLOCKS}), len(BLOCKS))

    def test_categories_are_valid(self):
        category_ids = {category["id"] for category in CATEGORIES}
        self.assertEqual(len(category_ids), len(CATEGORIES))
        for block in BLOCKS:
            self.assertIn(block["cat"], category_ids, block["key"])

    def test_field_keys_are_unique_per_block(self):
        for block in BLOCKS:
            keys = [field["key"] for field in block["fields"]]
            self.assertEqual(len(keys), len(set(keys)), block["key"])

    def test_examples_have_unique_ids_and_generate(self):
        ids = [example["id"] for example in EXAMPLES]
        self.assertEqual(len(ids), len(set(ids)))
        for example in EXAMPLES:
            with self.subTest(example=example["id"]):
                generated = Generator(example["project"]).generate()
                self.assertGreaterEqual(generated["functionCount"], 1)
                for export in generated["exports"]:
                    self.assertTrue(export["name"])

    def test_every_block_has_a_generator_emitter(self):
        generator = Generator(EXAMPLES[0]["project"])
        for block in BLOCKS:
            self.assertTrue(
                callable(getattr(generator, "emit_" + block["key"], None)),
                "Missing emitter for " + block["key"],
            )


if __name__ == "__main__":
    unittest.main()
