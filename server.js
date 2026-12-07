import { createApp } from './src/app.js';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 3000);

const server = createApp();

server.listen(PORT, HOST, () => {
  console.log(`DuoStreak Web dang chay tai http://${HOST}:${PORT}`);
});
