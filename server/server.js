const express = require('express');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 1e6
});

const PORT = process.env.PORT || 3000;

// Serve client static files
app.use('/', express.static(path.join(__dirname, '../client')));

// Simple in-memory store (for demo). Replace with Redis/DB for production.
const rooms = new Map();

function getRoom(r){
  if(!rooms.has(r)){
    rooms.set(r, { ops: [], users: {}, cursors: {} });
  }
  return rooms.get(r);
}

function pickColor(i){
  const palette = ['#e6194b','#3cb44b','#ffe119','#4363d8','#f58231','#911eb4','#46f0f0','#f032e6','#fabebe'];
  return palette[i % palette.length];
}

io.on('connection', (socket) => {
  let currentRoom = null;
  let myName = 'Anon';

  socket.on('join', ({ room = 'main', name = 'Anon' }) => {
    if(currentRoom) socket.leave(currentRoom);
    currentRoom = room;
    socket.join(room);
    myName = name;
    const r = getRoom(room);
    r.users[socket.id] = { name, color: pickColor(Object.keys(r.users).length) };
    // send snapshot (last N ops)
    const snapshot = { ops: r.ops.slice(-2000), users: r.users };
    socket.emit('snapshot', snapshot);
    io.to(room).emit('users', r.users);
  });

  socket.on('stroke', (op) => {
    if(!currentRoom) return;
    // sanity check
    if(!op || !op.points || op.points.length === 0) return;
    const r = getRoom(currentRoom);
    // append op
    r.ops.push(op);
    // trim
    if(r.ops.length > 10000) r.ops = r.ops.slice(-8000);
    // broadcast to others
    socket.to(currentRoom).emit('stroke', op);
  });

  socket.on('cursor', ({ pos, info }) => {
    if(!currentRoom) return;
    const r = getRoom(currentRoom);
    r.cursors[socket.id] = pos;
    socket.to(currentRoom).emit('cursor', { userId: socket.id, pos, info: r.users[socket.id] || info });
  });

  socket.on('undo', ({ targetOpId }) => {
    if(!currentRoom) return;
    const r = getRoom(currentRoom);
    const op = r.ops.find(o=>o.opId === targetOpId);
    if(op) op.undone = true;
    const tomb = { type:'undo', targetOpId, by: socket.id, ts: Date.now() };
    r.ops.push(tomb);
    io.to(currentRoom).emit('undo', tomb);
  });

  socket.on('redo', ({ targetOpId }) => {
    if(!currentRoom) return;
    const r = getRoom(currentRoom);
    const op = r.ops.find(o=>o.opId === targetOpId);
    if(op) op.undone = false;
    const tomb = { type:'redo', targetOpId, by: socket.id, ts: Date.now() };
    r.ops.push(tomb);
    io.to(currentRoom).emit('redo', tomb);
  });

  socket.on('clear', () => {
    if(!currentRoom) return;
    const r = getRoom(currentRoom);
    r.ops = [];
    io.to(currentRoom).emit('clear');
  });

  socket.on('requestFullSync', () => {
    if(!currentRoom) return;
    const r = getRoom(currentRoom);
    socket.emit('snapshot', { ops: r.ops.slice(-2000), users: r.users });
  });

  socket.on('disconnect', () => {
    if(!currentRoom) return;
    const r = getRoom(currentRoom);
    delete r.users[socket.id];
    delete r.cursors[socket.id];
    io.to(currentRoom).emit('users', r.users);
  });
});

server.listen(PORT, ()=> console.log('Server listening on', PORT));
