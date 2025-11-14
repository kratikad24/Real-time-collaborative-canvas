# Collaborative Canvas - Full Demo

This is a vanilla JS + Node.js (Socket.IO) collaborative drawing canvas demo.

## Run locally
1. Install:
   ```
   npm install
   ```
2. Start:
   ```
   npm start
   ```
3. Open `http://localhost:3000` in multiple browser windows to test.

## Features
- Brush / Eraser
- Color & Size
- Real-time sync with Socket.IO
- Cursor indicators for other users
- Basic global undo/redo (operation tombstones)
- Room support
- Clear room

## Deploy
- Push repository to GitHub.
- Deploy on Render as a Web Service (or Railway). Use `npm start`.
- For scaling across instances, use Redis + socket.io-redis adapter.

