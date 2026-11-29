require('dotenv').config();
const app = require('./app');
const { registerWebhook } = require('./telegram/bot');

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`API rodando em http://localhost:${PORT}`);
  registerWebhook().catch((e) => console.error('Falha ao registrar webhook do Telegram:', e));
});
