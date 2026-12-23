const { createApp } = require('./app');

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');

const { app } = createApp();
app.listen(port, '0.0.0.0', () => {
  console.log(`NestDecor API listening on port ${port}`);
  console.log(`Swagger UI: http://localhost:${port}/docs`);
});
