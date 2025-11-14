// Collaborative Canvas - Client
(() => {
  const socket = io();
  const canvas = document.getElementById('c');
  const cursorsLayer = document.getElementById('cursors');
  const ctx = canvas.getContext('2d');

  const nameEl = document.getElementById('name');
  const roomEl = document.getElementById('room');
  const joinBtn = document.getElementById('joinBtn');
  const usersList = document.getElementById('usersList');

  const brushBtn = document.getElementById('brushBtn');
  const eraserBtn = document.getElementById('eraserBtn');
  const colorEl = document.getElementById('color');
  const sizeEl = document.getElementById('size');
  const undoBtn = document.getElementById('undo');
  const redoBtn = document.getElementById('redo');
  const clearBtn = document.getElementById('clear');
  const fpsEl = document.getElementById('fps');

  let w = 0, h = 0;
  function resize(){ 
    // keep image when resizing
    const img = ctx.getImageData(0,0,canvas.width,canvas.height);
    canvas.width = window.innerWidth - 260; // account toolbar
    canvas.height = window.innerHeight - 100; // account header/footer
    ctx.putImageData(img, 0, 0);
    w = canvas.width; h = canvas.height;
  }
  window.addEventListener('resize', () => { try{ resize(); }catch(e){} });
  resize();

  // Drawing state
  let drawing = false;
  let tool = 'brush';
  let currentPoints = [];
  let myUserId = null;
  let room = 'main';
  let name = '';

  // Operation log locally cached for quick undo/redo UI (server is source of truth)
  let localOps = []; // mirrors server ops for quick replay
  const maxOpsKeep = 5000;

  // FPS counter
  let frames = 0; let lastFps = Date.now();
  function tickFPS(){ frames++; const now = Date.now(); if(now - lastFps >= 1000){ fpsEl.innerText = frames.toString(); frames=0; lastFps = now; } requestAnimationFrame(tickFPS);}
  requestAnimationFrame(tickFPS);

  // Tools UI
  function setActiveTool(t){
    tool = t;
    brushBtn.classList.toggle('active', t==='brush');
    eraserBtn.classList.toggle('active', t==='eraser');
  }
  brushBtn.onclick = ()=> setActiveTool('brush');
  eraserBtn.onclick = ()=> setActiveTool('eraser');

  function setCursorForUser(uid, pos, color, name){
    let el = document.querySelector(`[data-uid="${uid}"]`);
    if(!el){
      el = document.createElement('div'); el.className='cursor'; el.dataset.uid = uid;
      el.innerHTML = `<div class="dot"></div><div class="label">${name || 'Anon'}</div>`;
      cursorsLayer.appendChild(el);
    }
    el.style.left = (pos.x)+'px';
    el.style.top = (pos.y)+'px';
    el.querySelector('.dot').style.background = color || '#000';
  }

  function removeCursor(uid){
    const el = document.querySelector(`[data-uid="${uid}"]`);
    if(el) el.remove();
  }

  // Drawing helpers
  function drawStrokeOnCtx(stroke){
    if(!stroke || !stroke.points || stroke.points.length===0) return;
    ctx.save();
    if(stroke.tool === 'eraser'){
      ctx.globalCompositeOperation = 'destination-out';
    } else {
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.strokeStyle = stroke.color || '#000';
    ctx.lineWidth = stroke.width || 4;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    const p0 = stroke.points[0];
    ctx.moveTo(p0.x, p0.y);
    for(let i=1;i<stroke.points.length;i++){
      const p = stroke.points[i];
      ctx.lineTo(p.x,p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function replayAll(ops){
    ctx.clearRect(0,0,w,h);
    for(const op of ops){
      if(op.type === 'stroke' && !op.undone){
        drawStrokeOnCtx(op);
      } // ignore tombstones here as they modify op.undone
    }
  }

  // Networking & sync
  socket.on('connect', ()=> {
    myUserId = socket.id;
    console.log('connected', myUserId);
  });

  socket.on('snapshot', ({ops, users}) => {
    // replace localOps and replay
    localOps = ops || [];
    replayAll(localOps);
    renderUsers(users);
  });

  socket.on('stroke', (op) => {
    // incoming stroke from others
    localOps.push(op);
    if(localOps.length > maxOpsKeep) localOps.shift();
    drawStrokeOnCtx(op);
  });

  socket.on('cursor', ({ userId, pos, info }) => {
    setCursorForUser(userId, pos, info.color, info.name);
  });

  socket.on('users', (users) => {
    renderUsers(users);
  });

  socket.on('undo', ({ targetOpId }) => {
    // mark local op undone
    const op = localOps.find(o=>o.opId === targetOpId);
    if(op) op.undone = true;
    // for simplicity request full snapshot
    socket.emit('requestFullSync', { room });
  });

  socket.on('redo', ({ targetOpId }) => {
    const op = localOps.find(o=>o.opId === targetOpId);
    if(op) op.undone = false;
    socket.emit('requestFullSync', { room });
  });

  // UI: join
  joinBtn.onclick = () => {
    name = nameEl.value.trim() || 'Anon';
    room = (roomEl.value.trim() || 'main');
    socket.emit('join', { room, name });
  };

  function renderUsers(users){
    usersList.innerHTML = '';
    for(const uid in users){
      const u = users[uid];
      const li = document.createElement('li');
      li.innerHTML = `<span style="width:12px;height:12px;border-radius:50%;display:inline-block;background:${u.color};margin-right:8px"></span>${u.name}${uid===myUserId ? ' (you)': ''}`;
      usersList.appendChild(li);
    }
  }

  // Pointer handling with batching
  function getPos(e){
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    return { x, y };
  }

  function generateId(){ return Math.random().toString(36).slice(2,9) + Date.now().toString(36); }

  let partialTimer = null;
  function sendPartial(op){
    socket.emit('stroke', op);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if(!socket.connected) return;
    drawing = true;
    currentPoints = [];
    const p = getPos(e);
    currentPoints.push(p);
  });

  canvas.addEventListener('pointermove', (e) => {
    const pos = getPos(e);
    if(drawing){
      currentPoints.push(pos);
      // draw immediate
      const temp = { points: currentPoints.slice(-4), color: (tool==='eraser' ? '#fff' : colorEl.value), width: +sizeEl.value, tool };
      drawStrokeOnCtx(temp);
      // batch send every 6 points
      if(currentPoints.length % 6 === 0){
        const op = {
          opId: generateId(),
          userId: myUserId,
          type: 'stroke',
          points: currentPoints.slice(-12),
          color: colorEl.value,
          width: +sizeEl.value,
          tool,
          ts: Date.now(),
          final: false
        };
        socket.emit('stroke', op);
        localOps.push(op);
      }
    } else {
      // send cursor only
      socket.emit('cursor', { pos, info: { name, color: colorEl.value } });
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if(!drawing) return;
    drawing = false;
    const op = {
      opId: generateId(),
      userId: myUserId,
      type: 'stroke',
      points: currentPoints,
      color: colorEl.value,
      width: +sizeEl.value,
      tool,
      ts: Date.now(),
      final: true
    };
    socket.emit('stroke', op);
    localOps.push(op);
    if(localOps.length > maxOpsKeep) localOps.shift();
    currentPoints = [];
  });

  // Touch support - pointer events handle touch mostly; ensure preventDefault
  canvas.addEventListener('touchstart', (e)=>e.preventDefault(), {passive:false});

  // Undo/Redo actions (simple: undo last own op)
  undoBtn.onclick = () => {
    // find last op by me that's not undone
    for(let i=localOps.length-1;i>=0;i--){
      const o = localOps[i];
      if(o.userId === myUserId && o.type === 'stroke' && !o.undone){
        socket.emit('undo', { targetOpId: o.opId });
        return;
      }
    }
    alert('No op to undo (client-side).');
  };

  redoBtn.onclick = () => {
    // find last undone op by me
    for(let i=0;i<localOps.length;i++){
      const o = localOps[i];
      if(o.userId === myUserId && o.type === 'stroke' && o.undone){
        socket.emit('redo', { targetOpId: o.opId });
        return;
      }
    }
    alert('No op to redo (client-side).');
  };

  clearBtn.onclick = () => {
    if(confirm('Clear room canvas for everyone?')) {
      socket.emit('clear');
    }
  };

  // request full sync shortcut
  window.addEventListener('keydown', (e) => {
    if(e.key === 'r' && (e.ctrlKey||e.metaKey)) {
      e.preventDefault();
      socket.emit('requestFullSync', { room });
    }
  });

  // initial join to main automatically
  socket.emit('join', { room: 'main', name: 'Guest' });
})();
