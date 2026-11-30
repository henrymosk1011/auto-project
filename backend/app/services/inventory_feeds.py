"""Inventory feed adapter interface.

To add a paid inventory API: subclass InventoryFeed, implement fetch() to yield listing dicts
with the same keys as the CSV upload, register it in FEEDS, and run it from a daily job.
"""

import os
from collections.abc import Iterator


class InventoryFeed:
    name = "base"
    env_key = ""

    def is_configured(self) -> bool:
        return bool(self.env_key and os.getenv(self.env_key))

    def fetch(self, *, zipcode: str, radius_miles: int, makes: list[str]) -> Iterator[dict]:
        raise NotImplementedError


class ExampleApiFeed(InventoryFeed):
    """Placeholder showing the shape. Replace with a real provider once you pick one."""

    name = "example_api"
    env_key = "EXAMPLE_INVENTORY_API_KEY"

    def fetch(self, *, zipcode: str, radius_miles: int, makes: list[str]) -> Iterator[dict]:
        raise NotImplementedError("Pick an inventory data provider and implement this adapter")


FEEDS: dict[str, InventoryFeed] = {f.name: f for f in (ExampleApiFeed(),)}
