"""Real-time events.

``emit()`` persists a ``SystemEvent`` in the caller's transaction and queues the WebSocket
message on the session; messages are broadcast only **after the transaction commits**, so
clients never see events for data that was rolled back.

The broadcaster is in-process (single worker). For several workers, replace ``Broadcaster``
with a Redis/Postgres LISTEN-NOTIFY fan-out - the ``emit()`` API stays the same.
"""

import asyncio
import json
import logging
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any

from fastapi import WebSocket
from fastapi.encoders import jsonable_encoder
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.models import SystemEvent

logger = logging.getLogger(__name__)
_PENDING = "pending_ws_events"


class Broadcaster:
    def __init__(self) -> None:
        self._channels: dict[str, set[WebSocket]] = defaultdict(set)
        self._loop: asyncio.AbstractEventLoop | None = None

    async def connect(self, channel: str, ws: WebSocket) -> None:
        self._loop = asyncio.get_running_loop()
        self._channels[channel].add(ws)

    def disconnect(self, channel: str, ws: WebSocket) -> None:
        self._channels[channel].discard(ws)

    def subscribers(self, channel: str) -> int:
        return len(self._channels.get(channel, ()))

    async def _send(self, channel: str, text: str) -> None:
        for ws in list(self._channels.get(channel, ())):
            try:
                await ws.send_text(text)
            except Exception:  # noqa: BLE001 - a dead socket must not affect others
                self.disconnect(channel, ws)

    def publish(self, channel: str, message: dict[str, Any]) -> None:
        """Thread-safe: may be called from sync request handlers running in a threadpool."""
        if self._loop is None or not self._channels.get(channel):
            return
        text = json.dumps(jsonable_encoder(message))
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is self._loop:
            self._loop.create_task(self._send(channel, text))
        else:
            asyncio.run_coroutine_threadsafe(self._send(channel, text), self._loop)


broadcaster = Broadcaster()


def plant_channel(plant_id: int) -> str:
    return f"plants/{plant_id}"


def mission_channel(mission_id: int) -> str:
    return f"missions/{mission_id}"


# The drone simulator (apps/drone-sim) listens here for assigned missions and status changes.
DRONE_SIM_CHANNEL = "drone-sim"


def emit(
    db: Session,
    event_type: str,
    data: Any,
    *,
    plant_id: int | None = None,
    mission_id: int | None = None,
    drone_sim: bool = False,
    persist: bool = True,
) -> None:
    payload = jsonable_encoder(data)
    if persist:  # high-frequency telemetry is broadcast only
        db.add(SystemEvent(event_type=event_type, plant_id=plant_id, mission_id=mission_id, payload=payload))
    message = {"type": event_type, "ts": datetime.now(UTC).isoformat(), "data": payload}
    channels = []
    if plant_id is not None:
        channels.append(plant_channel(plant_id))
    if mission_id is not None:
        channels.append(mission_channel(mission_id))
    if drone_sim:
        channels.append(DRONE_SIM_CHANNEL)
    db.info.setdefault(_PENDING, []).append((channels, message))


@event.listens_for(Session, "after_commit")
def _flush_events(session: Session) -> None:
    for channels, message in session.info.pop(_PENDING, []):
        for channel in channels:
            broadcaster.publish(channel, message)


@event.listens_for(Session, "after_rollback")
def _drop_events(session: Session) -> None:
    session.info.pop(_PENDING, None)
