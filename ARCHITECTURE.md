# Architecture Overview

## Data model
- Each drawing action is an operation (op):
  {
    opId, userId, type: 'stroke', points: [{x,y},...], color, width, tool, ts, final
  }
- Undo/Redo are recorded as tombstone ops:
  { type: 'undo'|'redo', targetOpId, by, ts }

## Flow
- Client draws locally (instant).
- Client batches strokes and emits 'stroke' events to server.
- Server appends to room-op log and broadcasts to other clients.
- On join, server sends a 'snapshot' (last N ops). Client replays ops.

## Undo/Redo
- Server marks op.undone = true on undo.
- An undo is itself an op appended to the log to keep history.
- Clients replay op log deterministically.

## Scaling
- Use Redis + socket.io-redis for pub/sub and to sync ops across instances.
- Persist op logs and periodic canvas snapshots to object storage for new client sync.
