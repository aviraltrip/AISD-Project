from __future__ import annotations

import asyncio
from collections import defaultdict
from collections.abc import AsyncGenerator


class VenueEventBus:
    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[str]]] = defaultdict(set)

    async def publish(self, venue_id: str, event_name: str) -> None:
        for queue in list(self._subscribers.get(venue_id, set())):
            await queue.put(event_name)

    async def subscribe(self, venue_id: str) -> AsyncGenerator[str, None]:
        queue: asyncio.Queue[str] = asyncio.Queue()
        self._subscribers[venue_id].add(queue)
        try:
            while True:
                event_name = await queue.get()
                yield event_name
        finally:
            self._subscribers[venue_id].discard(queue)
